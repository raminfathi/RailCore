package store

import (
	"testing"

	"github.com/raminfathi/railcore/services/ixl-core/internal/model"
	"github.com/raminfathi/railcore/services/ixl-core/internal/simulator"
)

func TestScenarioStoreCRUDAndPathTraversalDefense(t *testing.T) {
	st := NewScenarioStore(t.TempDir())

	// Path traversal IDs must be rejected
	if _, err := st.Save(SavedScenario{ID: "../escape", Name: "bad"}); err == nil {
		t.Fatal("expected path traversal scenario ID to be rejected")
	}

	net := model.Network{
		NetworkID: "test-corridor",
		Stations:  []model.Station{{ID: "ST_A", Name: "Station A"}},
	}
	meta, err := st.Save(SavedScenario{
		ID:          "my-corridor-01",
		Name:        "My Saved Corridor",
		Description: "Night freight schedule",
		SavedBy:     "dispatcher",
		Network:     net,
		Trains:      []simulator.TrainConfig{{ID: "FRT-900", Name: "Night Freight"}},
	})
	if err != nil {
		t.Fatalf("Save failed: %v", err)
	}
	if meta.StationsCount != 1 || meta.TrainsCount != 1 {
		t.Fatalf("unexpected meta counts: %+v", meta)
	}

	list, err := st.List()
	if err != nil || len(list) != 1 || list[0].ID != "my-corridor-01" {
		t.Fatalf("List failed: %+v, err=%v", list, err)
	}

	loaded, err := st.Get("my-corridor-01")
	if err != nil || loaded.Network.NetworkID != "test-corridor" || len(loaded.Trains) != 1 {
		t.Fatalf("Get failed: %+v, err=%v", loaded, err)
	}

	if err := st.Delete("my-corridor-01"); err != nil {
		t.Fatalf("Delete failed: %v", err)
	}
	listAfter, _ := st.List()
	if len(listAfter) != 0 {
		t.Fatalf("expected 0 scenarios after delete, got %d", len(listAfter))
	}
}
