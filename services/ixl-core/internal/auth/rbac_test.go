package auth

import (
	"crypto/rand"
	"encoding/hex"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func randomTestValue(t *testing.T) string {
	t.Helper()
	b := make([]byte, 16)
	if _, err := rand.Read(b); err != nil {
		t.Fatalf("rand.Read: %v", err)
	}
	return hex.EncodeToString(b)
}

func TestTokenSignVerifyAndTamperRejection(t *testing.T) {
	ephemeralKey := randomTestValue(t)
	dispCred := randomTestValue(t)
	t.Setenv("RAILCORE_DISPATCHER_PASS", dispCred)

	mgr := NewManager(ephemeralKey, true)

	tok, p, err := mgr.Login("dispatcher", dispCred)
	if err != nil {
		t.Fatalf("expected dispatcher login to succeed, got %v", err)
	}
	if p.Role != RoleDispatcher || !p.Authenticated {
		t.Fatalf("unexpected principal: %+v", p)
	}

	verified, err := mgr.VerifyToken(tok)
	if err != nil {
		t.Fatalf("expected valid token, got %v", err)
	}
	if verified.Username != "dispatcher" || verified.Role != RoleDispatcher {
		t.Fatalf("unexpected verified principal: %+v", verified)
	}

	// Tamper with payload bytes -> HMAC check MUST fail
	parts := strings.Split(tok, ".")
	tampered := parts[0] + "X." + parts[1]
	if _, err := mgr.VerifyToken(tampered); err == nil {
		t.Fatal("expected tampered token to be rejected")
	}

	// Expired token -> MUST fail
	expiredTok, err := mgr.SignToken("dispatcher", RoleDispatcher, -1*time.Minute)
	if err != nil {
		t.Fatalf("sign failed: %v", err)
	}
	if _, err := mgr.VerifyToken(expiredTok); err == nil {
		t.Fatal("expected expired token to be rejected")
	}
}

func TestRBACPermissionMatrixEnforceModeAndDotEnv(t *testing.T) {
	if !HasPermission(RoleTechnician, RoleDispatcher) || !HasPermission(RoleTechnician, RoleTechnician) {
		t.Fatal("TECHNICIAN must satisfy all roles")
	}
	if !HasPermission(RoleDispatcher, RoleObserver) || HasPermission(RoleDispatcher, RoleTechnician) {
		t.Fatal("DISPATCHER must satisfy OBSERVER/DISPATCHER but not TECHNICIAN")
	}
	if HasPermission(RoleObserver, RoleDispatcher) {
		t.Fatal("OBSERVER must not satisfy DISPATCHER")
	}

	strictMgr := NewManager("", true)
	req := httptest.NewRequest("POST", "/api/v1/routes/call", nil)
	if _, err := strictMgr.ResolveRequest(req); err == nil {
		t.Fatal("strict enforce mode must reject unauthenticated requests")
	}
	if _, _, err := strictMgr.IssueRoleSessionToken(RoleTechnician, "demo"); err == nil {
		t.Fatal("strict enforce mode must block passwordless demo role switching")
	}

	devMgr := NewManager("", false)
	reqObs := httptest.NewRequest("POST", "/api/v1/routes/call", nil)
	reqObs.Header.Set("X-RailCore-Role", "OBSERVER")
	p, err := devMgr.ResolveRequest(reqObs)
	if err != nil || p.Role != RoleObserver {
		t.Fatalf("expected OBSERVER from header, got %+v, err=%v", p, err)
	}

	// Verify LoadDotEnv loads variables from a .env file cleanly
	envPath := filepath.Join(t.TempDir(), ".env")
	expectedVal := randomTestValue(t)
	if err := os.WriteFile(envPath, []byte("# comment\nRAILCORE_TEST_DOTENV_KEY=\""+expectedVal+"\"\n"), 0o600); err != nil {
		t.Fatalf("write .env: %v", err)
	}
	t.Cleanup(func() { _ = os.Unsetenv("RAILCORE_TEST_DOTENV_KEY") })
	if loaded := LoadDotEnv(envPath); loaded != envPath {
		t.Fatalf("expected LoadDotEnv to load %s, got %q", envPath, loaded)
	}
	if got := os.Getenv("RAILCORE_TEST_DOTENV_KEY"); got != expectedVal {
		t.Fatalf("expected env value %s, got %s", expectedVal, got)
	}
}
