package compiler

import (
	"fmt"
	"sort"

	"github.com/raminfathi/railcore/services/ixl-core/internal/model"
)

type stationIndex struct {
	tracks         map[string]model.TrackSection
	pointsByID     map[string]model.Point
	pointsByTrack  map[string]model.Point
	signalsByID    map[string]model.Signal
	signalsAtExit  map[string][]model.Signal
	signalsAtEntry map[string][]model.Signal
}

func buildStationIndex(st model.Station) *stationIndex {
	idx := &stationIndex{
		tracks:         make(map[string]model.TrackSection),
		pointsByID:     make(map[string]model.Point),
		pointsByTrack:  make(map[string]model.Point),
		signalsByID:    make(map[string]model.Signal),
		signalsAtExit:  make(map[string][]model.Signal),
		signalsAtEntry: make(map[string][]model.Signal),
	}
	for _, t := range st.Tracks {
		idx.tracks[t.ID] = t
	}
	for _, p := range st.Points {
		idx.pointsByID[p.ID] = p
		idx.pointsByTrack[p.TrackID] = p
	}
	for _, s := range st.Signals {
		idx.signalsByID[s.ID] = s
		kExit := fmt.Sprintf("%s:%s", s.Direction, s.ApproachTrack)
		idx.signalsAtExit[kExit] = append(idx.signalsAtExit[kExit], s)
		if s.ProtectedTrack != "" {
			kEntry := fmt.Sprintf("%s:%s", s.Direction, s.ProtectedTrack)
			idx.signalsAtEntry[kEntry] = append(idx.signalsAtEntry[kEntry], s)
		}
	}
	return idx
}

func CompileNetwork(net *model.Network) (*model.ControlTable, error) {
	if net == nil {
		return nil, fmt.Errorf("network is nil")
	}
	ct := &model.ControlTable{
		NetworkID: net.NetworkID,
		Routes:    []model.Route{},
	}
	for _, st := range net.Stations {
		idx := buildStationIndex(st)
		ct.Routes = append(ct.Routes, compileStation(net, st, idx)...)
	}
	sort.Slice(ct.Routes, func(i, j int) bool {
		return ct.Routes[i].ID < ct.Routes[j].ID
	})
	computeConflicts(net, ct)
	return ct, nil
}

type stepEdge struct {
	nextTrack string
	pointReq  *model.PointReq
}

func nextEdges(idx *stationIndex, curTrack, prevTrack string, dir model.Direction) []stepEdge {
	if pt, isPoint := idx.pointsByTrack[curTrack]; isPoint {
		enteringFromStem := (prevTrack == pt.StemTrack) ||
			(prevTrack == "" && ((dir == model.DirEastbound && pt.StemSide == model.SideWest) ||
				(dir == model.DirWestbound && pt.StemSide == model.SideEast)))

		if enteringFromStem {
			return []stepEdge{
				{nextTrack: pt.NormalTrack, pointReq: &model.PointReq{PointID: pt.ID, Position: model.PointNormal, Facing: true}},
				{nextTrack: pt.ReverseTrack, pointReq: &model.PointReq{PointID: pt.ID, Position: model.PointReverse, Facing: true}},
			}
		}
		if prevTrack == pt.NormalTrack {
			return []stepEdge{{nextTrack: pt.StemTrack, pointReq: &model.PointReq{PointID: pt.ID, Position: model.PointNormal, Facing: false}}}
		}
		if prevTrack == pt.ReverseTrack {
			return []stepEdge{{nextTrack: pt.StemTrack, pointReq: &model.PointReq{PointID: pt.ID, Position: model.PointReverse, Facing: false}}}
		}
		return nil
	}

	ts, ok := idx.tracks[curTrack]
	if !ok {
		return nil
	}
	var nxt string
	if dir == model.DirEastbound {
		nxt = ts.EastTrack
	} else {
		nxt = ts.WestTrack
	}
	if nxt == "" {
		return nil
	}
	return []stepEdge{{nextTrack: nxt}}
}

func compileStation(net *model.Network, st model.Station, idx *stationIndex) []model.Route {
	var routes []model.Route

	for _, entrySig := range st.Signals {
		if entrySig.Type == model.SignalBlockBoundary ||
			entrySig.Type == model.SignalBuffer ||
			entrySig.Type == model.SignalAutomaticBlock {
			continue
		}
		if entrySig.ProtectedTrack == "" {
			continue
		}

		var dfs func(curTrack, prevTrack string, tracks []string, pts []model.PointReq, visited map[string]bool)
		dfs = func(curTrack, prevTrack string, tracks []string, pts []model.PointReq, visited map[string]bool) {
			if visited[curTrack] {
				return
			}
			visited[curTrack] = true
			defer delete(visited, curTrack)

			curTracks := append(append([]string{}, tracks...), curTrack)
			kExit := fmt.Sprintf("%s:%s", entrySig.Direction, curTrack)
			if exitSigs := idx.signalsAtExit[kExit]; len(exitSigs) > 0 {
				for _, exitSig := range exitSigs {
					if exitSig.ID == entrySig.ID || exitSig.Type == model.SignalAutomaticBlock {
						continue
					}
					routes = append(routes, buildRoutesForPath(net, st, idx, entrySig, exitSig, curTracks, pts)...)
				}
				return
			}

			for _, edge := range nextEdges(idx, curTrack, prevTrack, entrySig.Direction) {
				nextPts := append([]model.PointReq{}, pts...)
				if edge.pointReq != nil {
					nextPts = append(nextPts, *edge.pointReq)
					if ptObj := idx.pointsByID[edge.pointReq.PointID]; ptObj.CoupledWith != "" {
						nextPts = append(nextPts, model.PointReq{
							PointID:  ptObj.CoupledWith,
							Position: edge.pointReq.Position,
							Facing:   false,
						})
					}
				}
				dfs(edge.nextTrack, curTrack, curTracks, nextPts, visited)
			}
		}

		dfs(entrySig.ProtectedTrack, entrySig.ApproachTrack, nil, nil, make(map[string]bool))
	}
	return routes
}

func buildRoutesForPath(
	net *model.Network,
	st model.Station,
	idx *stationIndex,
	entrySig, exitSig model.Signal,
	tracks []string,
	pts []model.PointReq,
) []model.Route {
	var out []model.Route
	isSidingOrShunt := entrySig.Type == model.SignalShunt || exitSig.Type == model.SignalBuffer

	// Collect interlocked Level Crossings situated on any track of this route
	var lxIDs []string
	for _, lx := range st.LevelCrossings {
		for _, t := range tracks {
			if t == lx.TrackID {
				lxIDs = append(lxIDs, lx.ID)
				break
			}
		}
	}

	if !isSidingOrShunt {
		ovl := computeOverlap(net, idx, exitSig)
		flanks := computeFlankProtection(idx, entrySig, exitSig, pts, ovl.PointsRequired)
		srr := computeSRRGroups(idx, tracks, pts)

		mainRoute := model.Route{
			ID:                   fmt.Sprintf("R_%s_TO_%s_MAIN", entrySig.ID, exitSig.ID),
			StationID:            st.ID,
			MovementClass:        model.ClassMain,
			EntrySignal:          entrySig.ID,
			ExitSignal:           exitSig.ID,
			Direction:            entrySig.Direction,
			MainTracks:           tracks,
			DestAllowOccupied:    false,
			PointsRequired:       dedupPoints(pts),
			Overlap:              ovl,
			FlankProtection:      flanks,
			LevelCrossingsClosed: lxIDs,
			ApproachLocking: model.ApproachLockSpec{
				ApproachTrack:   entrySig.ApproachTrack,
				ReleaseTimerSec: net.DefaultApproachTimerSec,
			},
			ExitBlockID: exitSig.BlockID,
			SRRGroups:   srr,
		}
		out = append(out, mainRoute)

		if entrySig.SupportsCallingOn && exitSig.Type == model.SignalExit {
			coRoute := model.Route{
				ID:                   fmt.Sprintf("R_%s_TO_%s_CALLING_ON", entrySig.ID, exitSig.ID),
				StationID:            st.ID,
				MovementClass:        model.ClassCallingOn,
				EntrySignal:          entrySig.ID,
				ExitSignal:           exitSig.ID,
				Direction:            entrySig.Direction,
				MainTracks:           tracks,
				DestAllowOccupied:    true,
				PointsRequired:       dedupPoints(pts),
				Overlap:              model.OverlapSpec{Required: false},
				FlankProtection:      []model.FlankElement{},
				LevelCrossingsClosed: lxIDs,
				ApproachLocking: model.ApproachLockSpec{
					ApproachTrack:   entrySig.ApproachTrack,
					ReleaseTimerSec: net.DefaultApproachTimerSec,
				},
				SRRGroups: srr,
			}
			out = append(out, coRoute)
		}
	}

	if (entrySig.Type == model.SignalShunt || entrySig.SupportsShunt) &&
		(exitSig.Type == model.SignalBuffer || exitSig.Type == model.SignalExit) &&
		isSidingOrShunt {
		srr := computeSRRGroups(idx, tracks, pts)
		shuntRoute := model.Route{
			ID:                   fmt.Sprintf("R_%s_TO_%s_SHUNT", entrySig.ID, exitSig.ID),
			StationID:            st.ID,
			MovementClass:        model.ClassShunt,
			EntrySignal:          entrySig.ID,
			ExitSignal:           exitSig.ID,
			Direction:            entrySig.Direction,
			MainTracks:           tracks,
			DestAllowOccupied:    true,
			PointsRequired:       dedupPoints(pts),
			Overlap:              model.OverlapSpec{Required: false},
			FlankProtection:      []model.FlankElement{},
			LevelCrossingsClosed: lxIDs,
			ApproachLocking: model.ApproachLockSpec{
				ApproachTrack:   entrySig.ApproachTrack,
				ReleaseTimerSec: 0,
			},
			SRRGroups: srr,
		}
		out = append(out, shuntRoute)
	}

	return out
}

func computeOverlap(net *model.Network, idx *stationIndex, exitSig model.Signal) model.OverlapSpec {
	if exitSig.Type == model.SignalBlockBoundary || exitSig.Type == model.SignalBuffer || exitSig.ProtectedTrack == "" || net.DefaultOverlapM <= 0 {
		return model.OverlapSpec{Required: false}
	}

	ovl := model.OverlapSpec{
		Required:       true,
		LengthM:        net.DefaultOverlapM,
		TracksClear:    []string{},
		PointsRequired: []model.PointReq{},
	}
	accumulated := 0.0
	cur := exitSig.ProtectedTrack
	prev := exitSig.ApproachTrack
	visited := make(map[string]bool)

	for cur != "" && accumulated < net.DefaultOverlapM && !visited[cur] {
		visited[cur] = true
		ts, ok := idx.tracks[cur]
		if !ok {
			break
		}
		ovl.TracksClear = append(ovl.TracksClear, cur)
		accumulated += ts.LengthM

		edges := nextEdges(idx, cur, prev, exitSig.Direction)
		if len(edges) == 0 {
			break
		}
		chosen := edges[0]
		if pt, isPt := idx.pointsByTrack[cur]; isPt && len(edges) == 2 && pt.FlankEscapeReverse {
			chosen = edges[1]
		}
		if chosen.pointReq != nil {
			ovl.PointsRequired = append(ovl.PointsRequired, *chosen.pointReq)
		}
		if accumulated >= net.DefaultOverlapM {
			break
		}
		prev = cur
		cur = chosen.nextTrack
	}

	ovl.PointsRequired = dedupPoints(ovl.PointsRequired)
	return ovl
}

func computeFlankProtection(
	idx *stationIndex,
	entrySig, exitSig model.Signal,
	routePts, ovlPts []model.PointReq,
) []model.FlankElement {
	flanks := []model.FlankElement{}
	seen := make(map[string]bool)

	allPts := append(append([]model.PointReq{}, routePts...), ovlPts...)
	for _, pr := range allPts {
		pt, ok := idx.pointsByID[pr.PointID]
		if !ok {
			continue
		}
		unusedTrack := pt.ReverseTrack
		if pr.Position == model.PointReverse {
			unusedTrack = pt.NormalTrack
		}
		if unusedTrack == "" {
			continue
		}

		foulingDir := model.DirWestbound
		if pt.StemSide == model.SideEast {
			foulingDir = model.DirEastbound
		}

		if fpt, hasPt := idx.pointsByTrack[unusedTrack]; hasPt {
			facingFouling := (foulingDir == model.DirEastbound && fpt.StemSide == model.SideWest) ||
				(foulingDir == model.DirWestbound && fpt.StemSide == model.SideEast)

			if facingFouling {
				var escapePos model.PointPosition
				if fpt.NormalTrack == pt.TrackID {
					escapePos = model.PointReverse
				} else if fpt.ReverseTrack == pt.TrackID {
					escapePos = model.PointNormal
				}
				if escapePos != "" {
					key := fmt.Sprintf("POINT:%s:%s", fpt.ID, escapePos)
					if !seen[key] {
						seen[key] = true
						flanks = append(flanks, model.FlankElement{
							ElementType: "POINT", ElementID: fpt.ID, RequiredState: string(escapePos), Priority: 1, ProtectedBy: pt.ID,
						})
					}
				}
				kEntry := fmt.Sprintf("%s:%s", foulingDir, fpt.TrackID)
				for _, sig := range idx.signalsAtEntry[kEntry] {
					if sig.ID == entrySig.ID || sig.ID == exitSig.ID {
						continue
					}
					key := fmt.Sprintf("SIGNAL:%s:RED", sig.ID)
					if !seen[key] {
						seen[key] = true
						flanks = append(flanks, model.FlankElement{
							ElementType: "SIGNAL", ElementID: sig.ID, RequiredState: string(model.AspectRed), Priority: 2, ProtectedBy: pt.ID,
						})
					}
				}
				continue
			}
		}

		kExit := fmt.Sprintf("%s:%s", foulingDir, unusedTrack)
		for _, sig := range idx.signalsAtExit[kExit] {
			if sig.ID == entrySig.ID || sig.ID == exitSig.ID {
				continue
			}
			key := fmt.Sprintf("SIGNAL:%s:RED", sig.ID)
			if !seen[key] {
				seen[key] = true
				flanks = append(flanks, model.FlankElement{
					ElementType: "SIGNAL", ElementID: sig.ID, RequiredState: string(model.AspectRed), Priority: 2, ProtectedBy: pt.ID,
				})
			}
		}
	}

	sort.Slice(flanks, func(i, j int) bool {
		if flanks[i].Priority != flanks[j].Priority {
			return flanks[i].Priority < flanks[j].Priority
		}
		return flanks[i].ElementID < flanks[j].ElementID
	})
	return flanks
}

func computeSRRGroups(idx *stationIndex, tracks []string, pts []model.PointReq) []model.SRRGroup {
	ptByTrack := make(map[string][]string)
	for _, pr := range pts {
		if pt, ok := idx.pointsByID[pr.PointID]; ok {
			ptByTrack[pt.TrackID] = append(ptByTrack[pt.TrackID], pt.ID)
		}
	}
	var groups []model.SRRGroup
	for i, t := range tracks {
		groups = append(groups, model.SRRGroup{Seq: i + 1, TrackID: t, UnlockPoints: ptByTrack[t]})
	}
	return groups
}

func computeConflicts(net *model.Network, ct *model.ControlTable) {
	pointTrack := make(map[string]string)
	singleTrackBlocks := make(map[string]bool)
	for _, st := range net.Stations {
		for _, p := range st.Points {
			pointTrack[p.ID] = p.TrackID
		}
	}
	for _, b := range net.InterstationBlocks {
		if b.SingleTrack {
			singleTrackBlocks[b.ID] = true
		}
	}

	for i := range ct.Routes {
		conflicts := []string{}
		for j := range ct.Routes {
			if i == j {
				continue
			}
			if routesConflict(ct.Routes[i], ct.Routes[j], pointTrack, singleTrackBlocks) {
				conflicts = append(conflicts, ct.Routes[j].ID)
			}
		}
		sort.Strings(conflicts)
		ct.Routes[i].ConflictingRoutes = conflicts
	}
}

func routesConflict(a, b model.Route, pointTrack map[string]string, singleTrackBlocks map[string]bool) bool {
	if a.EntrySignal == b.EntrySignal {
		return true
	}

	chainedAB := a.MovementClass == model.ClassMain && b.MovementClass == model.ClassMain &&
		a.Direction == b.Direction && a.ExitSignal == b.EntrySignal
	chainedBA := a.MovementClass == model.ClassMain && b.MovementClass == model.ClassMain &&
		a.Direction == b.Direction && b.ExitSignal == a.EntrySignal

	mainA := make(map[string]bool)
	for _, t := range a.MainTracks {
		mainA[t] = true
	}
	for _, t := range b.MainTracks {
		if mainA[t] {
			return true
		}
	}
	if !chainedAB {
		for _, t := range a.Overlap.TracksClear {
			for _, tb := range b.MainTracks {
				if t == tb {
					return true
				}
			}
		}
	}
	if !chainedBA {
		for _, t := range b.Overlap.TracksClear {
			for _, ta := range a.MainTracks {
				if t == ta {
					return true
				}
			}
		}
	}
	ovlA := make(map[string]bool)
	for _, t := range a.Overlap.TracksClear {
		ovlA[t] = true
	}
	for _, t := range b.Overlap.TracksClear {
		if ovlA[t] {
			return true
		}
	}

	ptsA := collectAllPointStates(a)
	ptsB := collectAllPointStates(b)
	for pid, posA := range ptsA {
		if posB, exists := ptsB[pid]; exists && posA != posB {
			return true
		}
	}

	for _, f := range a.FlankProtection {
		if f.ElementType == "SIGNAL" && f.ElementID == b.EntrySignal {
			return true
		}
		if f.ElementType == "POINT" {
			ft := pointTrack[f.ElementID]
			for _, t := range b.MainTracks {
				if t == ft {
					return true
				}
			}
		}
	}
	for _, f := range b.FlankProtection {
		if f.ElementType == "SIGNAL" && f.ElementID == a.EntrySignal {
			return true
		}
		if f.ElementType == "POINT" {
			ft := pointTrack[f.ElementID]
			for _, t := range a.MainTracks {
				if t == ft {
					return true
				}
			}
		}
	}

	if a.ExitBlockID != "" && a.ExitBlockID == b.ExitBlockID {
		if singleTrackBlocks[a.ExitBlockID] || a.Direction != b.Direction {
			return true
		}
	}
	return false
}

func collectAllPointStates(r model.Route) map[string]model.PointPosition {
	m := make(map[string]model.PointPosition)
	for _, p := range r.PointsRequired {
		m[p.PointID] = p.Position
	}
	for _, p := range r.Overlap.PointsRequired {
		m[p.PointID] = p.Position
	}
	for _, f := range r.FlankProtection {
		if f.ElementType == "POINT" {
			m[f.ElementID] = model.PointPosition(f.RequiredState)
		}
	}
	return m
}

func dedupPoints(pts []model.PointReq) []model.PointReq {
	seen := make(map[string]bool)
	res := []model.PointReq{}
	for _, p := range pts {
		if !seen[p.PointID] {
			seen[p.PointID] = true
			res = append(res, p)
		}
	}
	return res
}
