package recorder_test

import (
	"testing"

	"github.com/raminfathi/railcore/services/ixl-core/internal/interlocking"
	"github.com/raminfathi/railcore/services/ixl-core/internal/model"
	"github.com/raminfathi/railcore/services/ixl-core/internal/recorder"
	"github.com/raminfathi/railcore/services/ixl-core/internal/simulator"
)

func TestBlackBoxRecorderCapturesAndScrubsFrames(t *testing.T) {
	dir := t.TempDir()
	rec := recorder.NewRecorder(dir, 50)

	for _, sec := range []float64{0, 2, 5, 10, 15} {
		snap := simulator.SimulatorSnapshot{
			SimTimeSec: sec,
			Interlocking: interlocking.EngineSnapshot{
				TrackStates: map[string]model.TrackState{
					"TC_B_M1": func() model.TrackState {
						if sec == 10 {
							return model.TrackFaultOccupied
						}
						return model.TrackClear
					}(),
				},
			},
		}
		rec.RecordIfDue(snap, false)
	}

	st := rec.Status()
	// Sample interval is 5s -> expects frames at 0, 5, 10, 15 (4 frames)
	if st.FrameCount != 4 {
		t.Fatalf("expected 4 recorded frames, got %d", st.FrameCount)
	}
	if st.Summaries[2].FaultCount != 1 {
		t.Fatalf("expected FaultCount=1 at t=10s frame, got %d", st.Summaries[2].FaultCount)
	}
	fr, ok := rec.GetFrame(2)
	if !ok || fr.SimTimeSec != 10 {
		t.Fatalf("expected frame 2 at t=10s, got ok=%v t=%.1f", ok, fr.SimTimeSec)
	}
	if len(rec.ExportJSONL()) == 0 {
		t.Fatalf("expected non-empty JSONL export")
	}
}
