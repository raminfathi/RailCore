package audit

import "testing"

func TestAuditHashChainIntegrityAndTamperDetection(t *testing.T) {
	dir := t.TempDir()
	logger := NewLogger(dir, 100)

	e1 := logger.Record(10.0, "dispatcher", "DISPATCHER", "ROUTE_CALL", "S_A->S_B", true, "OK", "Route locked")
	e2 := logger.Record(15.5, "technician", "TECHNICIAN", "FAULT_TRACK", "T_B_M1", true, "OK", "faulted=true")
	e3 := logger.Record(20.0, "observer", "OBSERVER", "POINT_THROW", "P_B_101", false, "RBAC_FORBIDDEN", "denied")

	if e2.PrevHash != e1.Hash || e3.PrevHash != e2.Hash {
		t.Fatalf("hash chain pointers mismatch: e1=%s e2.prev=%s e3.prev=%s", e1.Hash, e2.PrevHash, e3.PrevHash)
	}

	valid, count, broken := logger.VerifyChain()
	if !valid || count != 3 || broken != 0 {
		t.Fatalf("expected valid chain of 3 entries, got valid=%t count=%d broken=%d", valid, count, broken)
	}

	// List returns newest-first
	list := logger.List(2)
	if len(list) != 2 || list[0].Seq != 3 || list[1].Seq != 2 {
		t.Fatalf("unexpected newest-first list order: %+v", list)
	}

	// Simulate in-memory tampering of entry #2 -> VerifyChain MUST detect broken seq 2
	logger.entries[1].Action = "TAMPERED_ACTION"
	valid, _, broken = logger.VerifyChain()
	if valid || broken != 2 {
		t.Fatalf("expected tamper detection at seq 2, got valid=%t broken=%d", valid, broken)
	}
}
