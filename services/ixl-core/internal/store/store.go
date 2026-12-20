package store

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/raminfathi/railcore/services/ixl-core/internal/model"
	"github.com/raminfathi/railcore/services/ixl-core/internal/simulator"
)

var safeIDPattern = regexp.MustCompile(`^[a-zA-Z0-9_-]{1,64}$`)

// SavedScenario persists a complete corridor network + train fleet configuration on disk.
type SavedScenario struct {
	ID          string                  `json:"id"`
	Name        string                  `json:"name"`
	Description string                  `json:"description"`
	SavedBy     string                  `json:"saved_by"`
	SavedAt     string                  `json:"saved_at"`
	Network     model.Network           `json:"network"`
	Trains      []simulator.TrainConfig `json:"trains"`
}

// ScenarioMeta is a lightweight summary returned when listing saved scenarios.
type ScenarioMeta struct {
	ID            string `json:"id"`
	Name          string `json:"name"`
	Description   string `json:"description"`
	NetworkID     string `json:"network_id"`
	StationsCount int    `json:"stations_count"`
	TrainsCount   int    `json:"trains_count"`
	SavedBy       string `json:"saved_by"`
	SavedAt       string `json:"saved_at"`
}

// ScenarioStore provides atomic, zero-dependency file persistence under data/scenarios/.
type ScenarioStore struct {
	mu  sync.RWMutex
	dir string
}

func NewScenarioStore(baseDir string) *ScenarioStore {
	dir := filepath.Join(baseDir, "scenarios")
	_ = os.MkdirAll(dir, 0o755)
	return &ScenarioStore{dir: dir}
}

func sanitizeID(raw string) (string, error) {
	s := strings.TrimSpace(raw)
	s = strings.ReplaceAll(s, " ", "-")
	if !safeIDPattern.MatchString(s) {
		return "", errors.New("scenario id must be 1-64 chars matching [a-zA-Z0-9_-]")
	}
	return s, nil
}

func (s *ScenarioStore) filePath(id string) string {
	return filepath.Join(s.dir, id+".json")
}

func (s *ScenarioStore) Save(sc SavedScenario) (ScenarioMeta, error) {
	id, err := sanitizeID(sc.ID)
	if err != nil {
		return ScenarioMeta{}, err
	}
	if strings.TrimSpace(sc.Name) == "" {
		sc.Name = id
	}
	if len(sc.Network.Stations) == 0 {
		return ScenarioMeta{}, errors.New("scenario network must contain at least one station")
	}
	sc.ID = id
	sc.SavedAt = time.Now().UTC().Format(time.RFC3339)

	raw, err := json.MarshalIndent(sc, "", "  ")
	if err != nil {
		return ScenarioMeta{}, err
	}

	s.mu.Lock()
	defer s.mu.Unlock()

	if err := os.MkdirAll(s.dir, 0o755); err != nil {
		return ScenarioMeta{}, err
	}
	target := s.filePath(id)
	tmp := target + ".tmp"
	if err := os.WriteFile(tmp, raw, 0o644); err != nil {
		return ScenarioMeta{}, err
	}
	if err := os.Rename(tmp, target); err != nil {
		_ = os.Remove(tmp)
		return ScenarioMeta{}, err
	}
	return metaOf(sc), nil
}

func (s *ScenarioStore) List() ([]ScenarioMeta, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()

	entries, err := os.ReadDir(s.dir)
	if err != nil {
		if os.IsNotExist(err) {
			return []ScenarioMeta{}, nil
		}
		return nil, err
	}

	out := make([]ScenarioMeta, 0, len(entries))
	for _, entry := range entries {
		if entry.IsDir() || !strings.HasSuffix(entry.Name(), ".json") {
			continue
		}
		raw, err := os.ReadFile(filepath.Join(s.dir, entry.Name()))
		if err != nil {
			continue
		}
		var sc SavedScenario
		if err := json.Unmarshal(raw, &sc); err != nil {
			continue
		}
		out = append(out, metaOf(sc))
	}
	sort.Slice(out, func(i, j int) bool {
		return out[i].SavedAt > out[j].SavedAt
	})
	return out, nil
}

func (s *ScenarioStore) Get(id string) (SavedScenario, error) {
	cleanID, err := sanitizeID(id)
	if err != nil {
		return SavedScenario{}, err
	}
	s.mu.RLock()
	defer s.mu.RUnlock()

	raw, err := os.ReadFile(s.filePath(cleanID))
	if err != nil {
		if os.IsNotExist(err) {
			return SavedScenario{}, fmt.Errorf("scenario %q not found", cleanID)
		}
		return SavedScenario{}, err
	}
	var sc SavedScenario
	if err := json.Unmarshal(raw, &sc); err != nil {
		return SavedScenario{}, err
	}
	return sc, nil
}

func (s *ScenarioStore) Delete(id string) error {
	cleanID, err := sanitizeID(id)
	if err != nil {
		return err
	}
	s.mu.Lock()
	defer s.mu.Unlock()

	if err := os.Remove(s.filePath(cleanID)); err != nil {
		if os.IsNotExist(err) {
			return fmt.Errorf("scenario %q not found", cleanID)
		}
		return err
	}
	return nil
}

func metaOf(sc SavedScenario) ScenarioMeta {
	return ScenarioMeta{
		ID:            sc.ID,
		Name:          sc.Name,
		Description:   sc.Description,
		NetworkID:     sc.Network.NetworkID,
		StationsCount: len(sc.Network.Stations),
		TrainsCount:   len(sc.Trains),
		SavedBy:       sc.SavedBy,
		SavedAt:       sc.SavedAt,
	}
}
