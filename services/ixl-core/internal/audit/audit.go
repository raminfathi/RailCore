package audit

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"sync"
	"time"
)

const (
	genesisHash             = "GENESIS"
	defaultMaxAuditFileSize = int64(10 * 1024 * 1024) // 10 MiB
)

// Entry is a single tamper-evident operator audit log record chained by SHA-256.
type Entry struct {
	Seq        int64   `json:"seq"`
	Timestamp  string  `json:"timestamp"`
	SimTimeSec float64 `json:"sim_time_sec"`
	Actor      string  `json:"actor"`
	Role       string  `json:"role"`
	Action     string  `json:"action"`
	Target     string  `json:"target"`
	Accepted   bool    `json:"accepted"`
	Code       string  `json:"code"`
	Message    string  `json:"message"`
	PrevHash   string  `json:"prev_hash"`
	Hash       string  `json:"hash"`
}

// Logger maintains an append-only hash-chained audit trail in memory and on disk.
type Logger struct {
	mu           sync.RWMutex
	maxEntries   int
	maxFileBytes int64
	entries      []Entry
	nextSeq      int64
	lastHash     string
	filePath     string
}

func NewLogger(dir string, maxEntries int) *Logger {
	if maxEntries <= 10 {
		maxEntries = 1000
	}
	_ = os.MkdirAll(dir, 0o755)
	return &Logger{
		maxEntries:   maxEntries,
		maxFileBytes: defaultMaxAuditFileSize,
		entries:      make([]Entry, 0, maxEntries),
		nextSeq:      1,
		lastHash:     genesisHash,
		filePath:     filepath.Join(dir, "audit_log.jsonl"),
	}
}

func computeHash(e Entry) string {
	canonical := fmt.Sprintf("%d|%s|%.2f|%s|%s|%s|%s|%t|%s|%s",
		e.Seq, e.Timestamp, e.SimTimeSec, e.Actor, e.Role, e.Action, e.Target, e.Accepted, e.Code, e.PrevHash)
	sum := sha256.Sum256([]byte(canonical))
	return hex.EncodeToString(sum[:])
}

func (l *Logger) Record(simTime float64, actor, role, action, target string, accepted bool, code, message string) Entry {
	l.mu.Lock()
	defer l.mu.Unlock()

	e := Entry{
		Seq:        l.nextSeq,
		Timestamp:  time.Now().UTC().Format(time.RFC3339Nano),
		SimTimeSec: simTime,
		Actor:      actor,
		Role:       role,
		Action:     action,
		Target:     target,
		Accepted:   accepted,
		Code:       code,
		Message:    message,
		PrevHash:   l.lastHash,
	}
	e.Hash = computeHash(e)
	l.nextSeq++
	l.lastHash = e.Hash

	if len(l.entries) >= l.maxEntries {
		l.entries = append(l.entries[1:], e)
	} else {
		l.entries = append(l.entries, e)
	}

	if raw, err := json.Marshal(e); err == nil {
		if l.maxFileBytes > 0 {
			if info, err := os.Stat(l.filePath); err == nil && info.Size() >= l.maxFileBytes {
				_ = os.Rename(l.filePath, l.filePath+".1")
			}
		}
		if f, err := os.OpenFile(l.filePath, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o644); err == nil {
			_, _ = f.Write(append(raw, '\n'))
			_ = f.Close()
		}
	}
	return e
}

// List returns audit entries in newest-first order (capped at limit if limit > 0).
func (l *Logger) List(limit int) []Entry {
	l.mu.RLock()
	defer l.mu.RUnlock()

	n := len(l.entries)
	if limit <= 0 || limit > n {
		limit = n
	}
	out := make([]Entry, 0, limit)
	for i := n - 1; i >= n-limit; i-- {
		out = append(out, l.entries[i])
	}
	return out
}

// VerifyChain validates the SHA-256 hash chain across all retained in-memory audit records.
func (l *Logger) VerifyChain() (valid bool, count int, brokenSeq int64) {
	l.mu.RLock()
	defer l.mu.RUnlock()

	count = len(l.entries)
	if count == 0 {
		return true, 0, 0
	}
	for i, e := range l.entries {
		if computeHash(e) != e.Hash {
			return false, count, e.Seq
		}
		if i > 0 && e.PrevHash != l.entries[i-1].Hash {
			return false, count, e.Seq
		}
		if i == 0 && e.Seq == 1 && e.PrevHash != genesisHash {
			return false, count, e.Seq
		}
	}
	return true, count, 0
}
