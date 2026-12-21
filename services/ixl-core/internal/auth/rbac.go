package auth

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"strings"
	"time"
)

// Role represents an operational RBAC role in RailCore CTC/IXL.
type Role string

const (
	RoleObserver   Role = "OBSERVER"
	RoleDispatcher Role = "DISPATCHER"
	RoleTechnician Role = "TECHNICIAN"
)

func RoleLevel(r Role) int {
	switch r {
	case RoleObserver:
		return 1
	case RoleDispatcher:
		return 2
	case RoleTechnician:
		return 3
	default:
		return 0
	}
}

func ParseRole(s string) (Role, bool) {
	switch Role(strings.ToUpper(strings.TrimSpace(s))) {
	case RoleObserver:
		return RoleObserver, true
	case RoleDispatcher:
		return RoleDispatcher, true
	case RoleTechnician:
		return RoleTechnician, true
	default:
		return "", false
	}
}

func HasPermission(actual, required Role) bool {
	return RoleLevel(actual) > 0 && RoleLevel(actual) >= RoleLevel(required)
}

type Principal struct {
	Username      string `json:"username"`
	Role          Role   `json:"role"`
	Authenticated bool   `json:"authenticated"`
}

type tokenClaims struct {
	Sub  string `json:"sub"`
	Role Role   `json:"role"`
	Exp  int64  `json:"exp"`
}

type userRecord struct {
	Password string
	Role     Role
}

// Manager handles HMAC-SHA256 signed session tokens and RBAC checks with zero external dependencies.
type Manager struct {
	secret  []byte
	enforce bool
	users   map[string]userRecord
}

func NewManager(secret string, enforce bool) *Manager {
	var key []byte
	if trimmed := strings.TrimSpace(secret); trimmed != "" {
		key = []byte(trimmed)
	} else {
		// Generate an ephemeral cryptographically random 256-bit key if RAILCORE_AUTH_SECRET is unset.
		key = make([]byte, 32)
		_, _ = rand.Read(key)
	}

	users := make(map[string]userRecord)
	if p := strings.TrimSpace(os.Getenv("RAILCORE_OBSERVER_PASS")); p != "" {
		users["observer"] = userRecord{Password: p, Role: RoleObserver}
	}
	if p := strings.TrimSpace(os.Getenv("RAILCORE_DISPATCHER_PASS")); p != "" {
		users["dispatcher"] = userRecord{Password: p, Role: RoleDispatcher}
	}
	if p := strings.TrimSpace(os.Getenv("RAILCORE_TECHNICIAN_PASS")); p != "" {
		users["technician"] = userRecord{Password: p, Role: RoleTechnician}
	}

	return &Manager{
		secret:  key,
		enforce: enforce,
		users:   users,
	}
}

// SetUserPassword registers or updates an operator account credential in memory.
func (m *Manager) SetUserPassword(username, password string, role Role) {
	u := strings.ToLower(strings.TrimSpace(username))
	if u == "" || strings.TrimSpace(password) == "" || RoleLevel(role) == 0 {
		return
	}
	m.users[u] = userRecord{Password: password, Role: role}
}

func NewManagerFromEnv() *Manager {
	secret := os.Getenv("RAILCORE_AUTH_SECRET")
	enf := strings.EqualFold(strings.TrimSpace(os.Getenv("RAILCORE_AUTH_ENFORCE")), "true") ||
		strings.TrimSpace(os.Getenv("RAILCORE_AUTH_ENFORCE")) == "1"
	return NewManager(secret, enf)
}

func (m *Manager) EnforceEnabled() bool {
	return m.enforce
}

func (m *Manager) Login(username, password string) (string, Principal, error) {
	u := strings.ToLower(strings.TrimSpace(username))
	rec, ok := m.users[u]
	if !ok || !hmac.Equal([]byte(rec.Password), []byte(password)) {
		return "", Principal{}, errors.New("invalid username or password")
	}
	tok, err := m.SignToken(u, rec.Role, 24*time.Hour)
	if err != nil {
		return "", Principal{}, err
	}
	return tok, Principal{Username: u, Role: rec.Role, Authenticated: true}, nil
}

// IssueRoleSessionToken issues a signed session token for demo/training role switching when strict enforcement is off.
func (m *Manager) IssueRoleSessionToken(role Role, username string) (string, Principal, error) {
	if m.enforce {
		return "", Principal{}, errors.New("password login required when RAILCORE_AUTH_ENFORCE is enabled")
	}
	if RoleLevel(role) == 0 {
		return "", Principal{}, errors.New("invalid role")
	}
	if strings.TrimSpace(username) == "" {
		username = strings.ToLower(string(role))
	}
	tok, err := m.SignToken(username, role, 24*time.Hour)
	if err != nil {
		return "", Principal{}, err
	}
	return tok, Principal{Username: username, Role: role, Authenticated: true}, nil
}

func (m *Manager) SignToken(username string, role Role, ttl time.Duration) (string, error) {
	claims := tokenClaims{
		Sub:  username,
		Role: role,
		Exp:  time.Now().UTC().Add(ttl).Unix(),
	}
	raw, err := json.Marshal(claims)
	if err != nil {
		return "", err
	}
	payload := base64.RawURLEncoding.EncodeToString(raw)
	sig := m.computeMAC(payload)
	return payload + "." + base64.RawURLEncoding.EncodeToString(sig), nil
}

func (m *Manager) VerifyToken(token string) (Principal, error) {
	parts := strings.Split(strings.TrimSpace(token), ".")
	if len(parts) != 2 {
		return Principal{}, errors.New("malformed token")
	}
	sig, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil {
		return Principal{}, errors.New("invalid token signature encoding")
	}
	expected := m.computeMAC(parts[0])
	if !hmac.Equal(sig, expected) {
		return Principal{}, errors.New("invalid token signature")
	}
	raw, err := base64.RawURLEncoding.DecodeString(parts[0])
	if err != nil {
		return Principal{}, errors.New("invalid token payload encoding")
	}
	var claims tokenClaims
	if err := json.Unmarshal(raw, &claims); err != nil {
		return Principal{}, errors.New("invalid token claims")
	}
	if time.Now().UTC().Unix() > claims.Exp {
		return Principal{}, errors.New("token expired")
	}
	if RoleLevel(claims.Role) == 0 {
		return Principal{}, errors.New("invalid role in token")
	}
	return Principal{Username: claims.Sub, Role: claims.Role, Authenticated: true}, nil
}

func (m *Manager) ResolveRequest(r *http.Request) (Principal, error) {
	authHeader := strings.TrimSpace(r.Header.Get("Authorization"))
	if strings.HasPrefix(strings.ToLower(authHeader), "bearer ") {
		token := strings.TrimSpace(authHeader[7:])
		return m.VerifyToken(token)
	}
	if m.enforce {
		return Principal{}, errors.New("authentication required")
	}
	if hdrRole := r.Header.Get("X-RailCore-Role"); hdrRole != "" {
		role, ok := ParseRole(hdrRole)
		if !ok {
			return Principal{}, errors.New("invalid X-RailCore-Role header")
		}
		actor := strings.TrimSpace(r.Header.Get("X-RailCore-Actor"))
		if actor == "" {
			actor = "session-" + strings.ToLower(string(role))
		}
		return Principal{Username: actor, Role: role, Authenticated: false}, nil
	}
	return Principal{Username: "local-operator", Role: RoleTechnician, Authenticated: false}, nil
}

func (m *Manager) computeMAC(payload string) []byte {
	mac := hmac.New(sha256.New, m.secret)
	_, _ = mac.Write([]byte(payload))
	return mac.Sum(nil)
}
