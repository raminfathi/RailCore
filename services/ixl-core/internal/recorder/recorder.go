package recorder

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"sync"

	"github.com/raminfathi/railcore/services/ixl-core/internal/model"
	"github.com/raminfathi/railcore/services/ixl-core/internal/simulator"
)

type FrameSummary struct {
	Index          int     `json:"index"`
	SimTimeSec     float64 `json:"sim_time_sec"`
	ActiveRoutes   int     `json:"active_routes"`
	FaultCount     int     `json:"fault_count"`
	SPADCount      int     `json:"spad_count"`
	CollisionCount int     `json:"collision_count"`
}

type RecorderStatus struct {
	FrameCount int            `json:"frame_count"`
	MinTimeSec float64        `json:"min_time_sec"`
	MaxTimeSec float64        `json:"max_time_sec"`
	FilePath   string         `json:"file_path"`
	Summaries  []FrameSummary `json:"summaries"`
}

const defaultMaxBlackBoxFileBytes int64 = 10 * 1024 * 1024 // 10 MiB per segment

// Recorder is an industrial Offline Maintenance Black-Box Event Recorder (NDJSON + Ring Buffer).
type Recorder struct {
	mu             sync.RWMutex
	maxFrames      int
	maxFileBytes   int64
	sampleEverySec float64
	frames         []simulator.SimulatorSnapshot
	lastRecordedT  float64
	filePath       string
}

func NewRecorder(dir string, maxFrames int) *Recorder {
	if maxFrames <= 10 {
		maxFrames = 600
	}
	_ = os.MkdirAll(dir, 0o755)
	return &Recorder{
		maxFrames:      maxFrames,
		maxFileBytes:   defaultMaxBlackBoxFileBytes,
		sampleEverySec: 5.0,
		frames:         make([]simulator.SimulatorSnapshot, 0, maxFrames),
		lastRecordedT:  -999.0,
		filePath:       filepath.Join(dir, "blackbox_events.jsonl"),
	}
}

// RecordIfDue captures a lightweight snapshot every 5 sim-seconds (or on reset/force).
func (r *Recorder) RecordIfDue(snap simulator.SimulatorSnapshot, force bool) {
	r.mu.Lock()
	defer r.mu.Unlock()

	// Simulation was reset or corridor hot-reloaded -> start fresh black-box segment
	if len(r.frames) > 0 && snap.SimTimeSec < r.lastRecordedT {
		r.frames = r.frames[:0]
		r.lastRecordedT = -999.0
	}

	if !force && len(r.frames) > 0 && (snap.SimTimeSec-r.lastRecordedT) < r.sampleEverySec {
		return
	}

	// Store compact frame without duplicating the growing MareyHistory array
	compact := snap
	compact.MareyHistory = []simulator.MareyPoint{}

	if len(r.frames) >= r.maxFrames {
		r.frames = append(r.frames[1:], compact)
	} else {
		r.frames = append(r.frames, compact)
	}
	r.lastRecordedT = snap.SimTimeSec

	// Best-effort append to persistent NDJSON black-box file on disk (with size-based rotation)
	if raw, err := json.Marshal(compact); err == nil {
		if r.maxFileBytes > 0 {
			if info, err := os.Stat(r.filePath); err == nil && info.Size() >= r.maxFileBytes {
				_ = os.Rename(r.filePath, r.filePath+".1")
			}
		}
		if f, err := os.OpenFile(r.filePath, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o644); err == nil {
			_, _ = f.Write(append(raw, '\n'))
			_ = f.Close()
		}
	}
}

func (r *Recorder) Status() RecorderStatus {
	r.mu.RLock()
	defer r.mu.RUnlock()

	summaries := make([]FrameSummary, len(r.frames))
	for i, fr := range r.frames {
		faults := 0
		for _, ts := range fr.Interlocking.TrackStates {
			if ts == model.TrackFaultOccupied {
				faults++
			}
		}
		for _, p := range fr.Interlocking.Points {
			if p.Faulted {
				faults++
			}
		}
		for _, lx := range fr.Interlocking.LevelCrossings {
			if lx.Faulted {
				faults++
			}
		}
		spads := 0
		for _, tr := range fr.Trains {
			spads += tr.SPADCount
		}
		summaries[i] = FrameSummary{
			Index:          i,
			SimTimeSec:     fr.SimTimeSec,
			ActiveRoutes:   len(fr.Interlocking.ActiveRoutes),
			FaultCount:     faults,
			SPADCount:      spads,
			CollisionCount: fr.CollisionCount,
		}
	}

	minT, maxT := 0.0, 0.0
	if len(r.frames) > 0 {
		minT = r.frames[0].SimTimeSec
		maxT = r.frames[len(r.frames)-1].SimTimeSec
	}

	return RecorderStatus{
		FrameCount: len(r.frames),
		MinTimeSec: minT,
		MaxTimeSec: maxT,
		FilePath:   r.filePath,
		Summaries:  summaries,
	}
}

func (r *Recorder) GetFrame(index int) (simulator.SimulatorSnapshot, bool) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	if index < 0 || index >= len(r.frames) {
		return simulator.SimulatorSnapshot{}, false
	}
	return r.frames[index], true
}

func (r *Recorder) ExportJSONL() []byte {
	r.mu.RLock()
	defer r.mu.RUnlock()
	var buf bytes.Buffer
	for _, fr := range r.frames {
		if raw, err := json.Marshal(fr); err == nil {
			buf.Write(raw)
			buf.WriteByte('\n')
		}
	}
	return buf.Bytes()
}
