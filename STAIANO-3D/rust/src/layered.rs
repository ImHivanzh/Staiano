//! `searchLayered` e `simplify3d` di grid-router.ts. La griglia e le quote del
//! vuoto (`spanAt`) restano in TypeScript e arrivano già calcolate.
use crate::math::hypot;
use std::collections::HashSet;

const LAYER_MARGIN: f64 = 0.01;
const NEIGHBOURS: [(i64, i64); 8] = [(1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1)];

#[link(wasm_import_module = "env")]
extern "C" {
    fn low_cost(elevation_m: f64) -> f64;
}

#[derive(Default)]
struct MinHeap {
    items: Vec<usize>,
    scores: Vec<f64>,
}

impl MinHeap {
    fn push(&mut self, item: usize, score: f64) {
        let mut i = self.items.len();
        self.items.push(item);
        self.scores.push(score);
        while i > 0 {
            let parent = (i - 1) >> 1;
            if self.scores[parent] <= score {
                break;
            }
            self.items[i] = self.items[parent];
            self.scores[i] = self.scores[parent];
            i = parent;
        }
        self.items[i] = item;
        self.scores[i] = score;
    }

    fn pop(&mut self) -> Option<usize> {
        let top = *self.items.first()?;
        let last_item = self.items.pop()?;
        let last_score = self.scores.pop()?;
        let length = self.items.len();
        if length > 0 {
            let mut i = 0;
            loop {
                let left = i * 2 + 1;
                let right = left + 1;
                let mut child = left;
                if right < length && self.scores[right] < self.scores[left] {
                    child = right;
                }
                if child >= length || self.scores[child] >= last_score {
                    break;
                }
                self.items[i] = self.items[child];
                self.scores[i] = self.scores[child];
                i = child;
            }
            self.items[i] = last_item;
            self.scores[i] = last_score;
        }
        Some(top)
    }
}

#[derive(Clone, Copy)]
struct Point {
    x: f64,
    y: f64,
    z: f64,
}

struct Reader<'a>(&'a [f64]);

impl<'a> Reader<'a> {
    fn one(&mut self) -> f64 {
        self.take(1)[0]
    }
    fn take(&mut self, n: usize) -> &'a [f64] {
        let (head, tail) = self.0.split_at(n);
        self.0 = tail;
        head
    }
}

struct Grid<'a> {
    cell: f64,
    min_x: f64,
    min_y: f64,
    cols: i64,
    rows: i64,
    free: &'a [f64],
}

impl Grid<'_> {
    fn is_free(&self, index: i64) -> bool {
        self.free[index as usize] != 0.0
    }
    fn center(&self, index: i64) -> (f64, f64) {
        (
            self.min_x + ((index % self.cols) as f64 + 0.5) * self.cell,
            self.min_y + ((index / self.cols) as f64 + 0.5) * self.cell,
        )
    }
    fn index_of(&self, x: f64, y: f64) -> i64 {
        let iy = (((y - self.min_y) / self.cell).floor() as i64).max(0).min(self.rows - 1);
        let ix = (((x - self.min_x) / self.cell).floor() as i64).max(0).min(self.cols - 1);
        iy * self.cols + ix
    }
}

/// `Math.round(z * 1000)` di JavaScript.
fn key(z: f64) -> i64 {
    (z * 1000.0 + 0.5).floor() as i64
}

fn search(data: &[f64], cost_of: &dyn Fn(f64) -> f64) -> Option<Vec<f64>> {
    let mut r = Reader(data);
    let (cell, min_x, min_y) = (r.one(), r.one(), r.one());
    let (cols, rows) = (r.one() as i64, r.one() as i64);
    let size = (cols * rows) as usize;
    let (from_x, to_x, from_y, to_y) = (r.one() as i64, r.one() as i64, r.one() as i64, r.one() as i64);
    let radius = r.one();
    // Quota assente = NaN.
    let start = Point { x: r.one(), y: r.one(), z: r.one() };
    let end = Point { x: r.one(), y: r.one(), z: r.one() };
    let or_zero = |z: f64| if z.is_nan() { 0.0 } else { z };
    let (start_z, end_z) = (or_zero(start.z), or_zero(end.z));
    let clearance = radius + LAYER_MARGIN;
    let grid = Grid { cell, min_x, min_y, cols, rows, free: r.take(size) };
    let lows = r.take(size);
    let highs = r.take(size);
    let obstacle_count = r.one() as usize;
    // [minX, minY, minZ, maxX, maxY, maxZ, collegato all'inizio, alla fine]
    let obstacles = r.take(obstacle_count * 8);
    let point_count = r.one() as usize;
    // [x, quota, z, raggio del tubo]
    let tube_points = r.take(point_count * 4);

    let mut intervals: Vec<Vec<(f64, f64)>> = vec![Vec::new(); size];
    let cells_in = |x0: f64, y0: f64, x1: f64, y1: f64, visit: &mut dyn FnMut(i64)| {
        let fx = from_x.max(((x0 - min_x) / cell).floor() as i64);
        let tx = to_x.min(((x1 - min_x) / cell).floor() as i64);
        let fy = from_y.max(((y0 - min_y) / cell).floor() as i64);
        let ty = to_y.min(((y1 - min_y) / cell).floor() as i64);
        for iy in fy..=ty {
            for ix in fx..=tx {
                let index = iy * cols + ix;
                if grid.is_free(index) {
                    visit(index);
                }
            }
        }
    };
    let collar_reach = (radius * 2.0).max(0.25);
    for o in obstacles.chunks_exact(8) {
        let (low, high) = (o[2] - clearance, o[5] + clearance);
        let (at_start, at_end) = (o[6] != 0.0, o[7] != 0.0);
        cells_in(o[0] - clearance, o[1] - clearance, o[3] + clearance, o[4] + clearance, &mut |index| {
            if at_start || at_end {
                let (x, y) = grid.center(index);
                if (at_start && hypot([x - start.x, y - start.y]) <= collar_reach)
                    || (at_end && hypot([x - end.x, y - end.y]) <= collar_reach)
                {
                    return;
                }
            }
            if high > low {
                intervals[index as usize].push((low, high));
            }
        });
    }
    let tube_reach = |tube_radius: f64| (tube_radius + radius + 0.02).max(1e-4);
    for p in tube_points.chunks_exact(4) {
        let reach = tube_reach(p[3]);
        cells_in(p[0] - reach, p[2] - reach, p[0] + reach, p[2] + reach, &mut |index| {
            if p[1] + reach > p[1] - reach {
                intervals[index as usize].push((p[1] - reach, p[1] + reach));
            }
        });
    }
    for list in intervals.iter_mut().filter(|l| l.len() > 1) {
        list.sort_by(|a, b| a.0.total_cmp(&b.0));
        let mut write = 1;
        for read in 1..list.len() {
            let current = list[read];
            if current.0 <= list[write - 1].1 + 1e-9 {
                list[write - 1].1 = list[write - 1].1.max(current.1);
            } else {
                list[write] = current;
                write += 1;
            }
        }
        list.truncate(write);
    }

    let mut candidates = vec![start_z, end_z];
    for iy in from_y..=to_y {
        for ix in from_x..=to_x {
            let index = (iy * cols + ix) as usize;
            if lows[index] != f64::INFINITY {
                candidates.extend([lows[index], highs[index]]);
            }
        }
    }
    let mut pinned: HashSet<i64> = [key(start_z), key(end_z)].into_iter().collect();
    for o in obstacles.chunks_exact(8) {
        for z in [o[2] - clearance, o[5] + clearance] {
            candidates.push(z);
            pinned.insert(key(z));
        }
    }
    for p in tube_points.chunks_exact(4) {
        let reach = tube_reach(p[3]);
        for z in [p[1] - reach, p[1] + reach] {
            candidates.push(z);
            pinned.insert(key(z));
        }
    }
    candidates.sort_by(|a, b| a.total_cmp(b));
    let mut levels: Vec<f64> = Vec::new();
    for value in candidates {
        if value.is_finite() && levels.last().map_or(true, |&last| value - last > 0.01) {
            levels.push(value);
        }
    }
    while levels.len() > 48 {
        let mut at = None;
        let mut gap = f64::INFINITY;
        for i in 0..levels.len() {
            if pinned.contains(&key(levels[i])) {
                continue;
            }
            let before = if i > 0 { levels[i] - levels[i - 1] } else { f64::INFINITY };
            let after = if i < levels.len() - 1 { levels[i + 1] - levels[i] } else { f64::INFINITY };
            let nearby = before.min(after);
            if nearby < gap {
                gap = nearby;
                at = Some(i);
            }
        }
        let Some(at) = at else { break };
        levels.remove(at);
    }

    let count = levels.len();
    let slot_count = size * count;
    let mut valid = vec![false; slot_count];
    for index in 0..size {
        if lows[index] == f64::INFINITY || !grid.is_free(index as i64) {
            continue;
        }
        let list = &intervals[index];
        let mut at = 0;
        for level in 0..count {
            let z = levels[level];
            if z < lows[index] - 1e-6 || z > highs[index] + 1e-6 {
                continue;
            }
            while at < list.len() && list[at].1 <= z {
                at += 1;
            }
            if at < list.len() && list[at].0 < z - 1e-9 {
                continue;
            }
            valid[index * count + level] = true;
        }
    }
    let has_level = |valid: &[bool], index: i64| {
        let first = index as usize * count;
        valid[first..first + count].iter().any(|&v| v)
    };
    let in_window = |ix: i64, iy: i64| ix >= from_x && iy >= from_y && ix <= to_x && iy <= to_y;
    let nearest = |point: Point| -> i64 {
        let exact = grid.index_of(point.x, point.y);
        if in_window(exact % cols, exact / cols) && grid.is_free(exact) && has_level(&valid, exact) {
            return exact;
        }
        let cx = ((point.x - min_x) / cell).floor() as i64;
        let cy = ((point.y - min_y) / cell).floor() as i64;
        let max_ring = ((3.0 / cell).ceil() as i64).max(6);
        let mut fallback = -1;
        for ring in 0..=max_ring {
            for dy in -ring..=ring {
                for dx in -ring..=ring {
                    if dx.abs().max(dy.abs()) != ring || !in_window(cx + dx, cy + dy) {
                        continue;
                    }
                    let index = (cy + dy) * cols + cx + dx;
                    if !grid.is_free(index) {
                        continue;
                    }
                    if has_level(&valid, index) {
                        return index;
                    }
                    if fallback < 0 {
                        fallback = index;
                    }
                }
            }
        }
        fallback
    };
    let (from, to) = (nearest(start), nearest(end));
    if from < 0 || to < 0 {
        return None;
    }
    for (index, desired) in [(from, start_z), (to, end_z)] {
        let i = index as usize;
        if has_level(&valid, index) || lows[i] == f64::INFINITY {
            continue;
        }
        let mut best = None;
        let mut best_distance = f64::INFINITY;
        for level in 0..count {
            let z = levels[level];
            if z < lows[i] - 1e-6 || z > highs[i] + 1e-6 {
                continue;
            }
            if (z - desired).abs() < best_distance {
                best_distance = (z - desired).abs();
                best = Some(level);
            }
        }
        if let Some(best) = best {
            valid[i * count + best] = true;
        }
    }
    if !has_level(&valid, from) || !has_level(&valid, to) {
        return None;
    }
    let goal = grid.center(to);
    let mut costs = vec![f64::INFINITY; slot_count];
    let mut previous = vec![usize::MAX; slot_count];
    let mut closed = vec![false; slot_count];
    let mut open = MinHeap::default();
    let heuristic = |slot: usize| {
        let (x, y) = grid.center((slot / count) as i64);
        hypot([x - goal.0, y - goal.1]) + 2.0 * (levels[slot % count] - end_z).abs()
    };
    let closest = |index: i64, desired: f64| {
        let mut best = None;
        let mut best_distance = f64::INFINITY;
        for level in 0..count {
            let slot = index as usize * count + level;
            if valid[slot] && (levels[level] - desired).abs() < best_distance {
                best_distance = (levels[level] - desired).abs();
                best = Some(slot);
            }
        }
        best
    };
    let start_slot = closest(from, start_z)?;
    let end_slot = closest(to, end_z)?;
    costs[start_slot] = 0.0;
    open.push(start_slot, heuristic(start_slot));
    let mut expanded = 0;
    let limit = slot_count.min(2_000_000);
    while expanded < limit {
        let Some(current) = open.pop() else { break };
        if closed[current] {
            continue;
        }
        closed[current] = true;
        expanded += 1;
        let index = (current / count) as i64;
        let level = current % count;
        if current == end_slot {
            let mut points = Vec::new();
            let mut slot = current;
            while slot != usize::MAX {
                let (x, y) = grid.center((slot / count) as i64);
                points.push(Point { x, y, z: levels[slot % count] });
                slot = previous[slot];
            }
            points.reverse();
            let free = |a: Point, b: Point| {
                let steps = (hypot([b.x - a.x, b.y - a.y]) / (cell * 0.5)).ceil().max(1.0) as usize;
                (0..=steps).all(|i| {
                    let t = i as f64 / steps as f64;
                    let (x, y, z) = (a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t);
                    let at = grid.index_of(x, y);
                    let i = at as usize;
                    grid.is_free(at)
                        && !(z < lows[i] - 1e-6 || z > highs[i] + 1e-6)
                        && !intervals[i].iter().any(|&(low, high)| z > low + 1e-9 && z < high - 1e-9)
                })
            };
            return Some(simplify(points, start, end, &free));
        }
        let (cx, cy) = (index % cols, index / cols);
        let z = levels[level];
        for (dx, dy) in NEIGHBOURS {
            let (ix, iy) = (cx + dx, cy + dy);
            if ix < 0 || iy < 0 || ix >= cols || iy >= rows {
                continue;
            }
            let next = iy * cols + ix;
            if !grid.is_free(next) {
                continue;
            }
            if dx != 0 && dy != 0 && (!grid.is_free(cy * cols + ix) || !grid.is_free(iy * cols + cx)) {
                continue;
            }
            let slot = next as usize * count + level;
            if !valid[slot] || closed[slot] {
                continue;
            }
            let (a, b) = (grid.center(next), grid.center(index));
            let cost = costs[current] + hypot([a.0 - b.0, a.1 - b.1]) * (1.0 + cost_of(z));
            if cost >= costs[slot] {
                continue;
            }
            costs[slot] = cost;
            previous[slot] = current;
            open.push(slot, cost + heuristic(slot));
        }
        for next_level in [level.wrapping_sub(1), level + 1] {
            if next_level >= count {
                continue;
            }
            let slot = index as usize * count + next_level;
            if !valid[slot] || closed[slot] {
                continue;
            }
            let (low, high) = (z.min(levels[next_level]), z.max(levels[next_level]));
            if intervals[index as usize].iter().any(|&(a, b)| a <= high && b >= low) {
                continue;
            }
            let cost = costs[current] + 1.5 * (levels[next_level] - z).abs() + 0.05;
            if cost >= costs[slot] {
                continue;
            }
            costs[slot] = cost;
            previous[slot] = current;
            open.push(slot, cost + heuristic(slot));
        }
    }
    None
}

fn simplify(points: Vec<Point>, start: Point, end: Point, free: &dyn Fn(Point, Point) -> bool) -> Vec<f64> {
    let first = points[0];
    let last = points[points.len() - 1];
    let mut all = Vec::with_capacity(points.len() + 2);
    all.push(Point { z: if start.z.is_nan() { first.z } else { start.z }, ..start });
    all.extend_from_slice(&points);
    all.push(Point { z: if end.z.is_nan() { last.z } else { end.z }, ..end });
    if all.len() > 2 && !free(all[0], all[1]) {
        all[0].z = first.z;
    }
    let n = all.len();
    if n > 2 && !free(all[n - 2], all[n - 1]) {
        all[n - 1].z = last.z;
    }
    let mut result = vec![all[0]];
    let mut index = 0;
    while index < n - 1 {
        let mut next = n - 1;
        while next > index + 1 && !free(all[index], all[next]) {
            next -= 1;
        }
        result.push(all[next]);
        index = next;
    }
    let mut beveled = Vec::new();
    for i in 0..result.len() {
        let point = result[i];
        if i == 0 || i == result.len() - 1 {
            beveled.push(point);
            continue;
        }
        let (before, after) = (result[i - 1], result[i + 1]);
        let a = [before.x - point.x, before.y - point.y, before.z - point.z];
        let b = [after.x - point.x, after.y - point.y, after.z - point.z];
        let (length_a, length_b) = (hypot(a), hypot(b));
        if length_a < 1e-6 || length_b < 1e-6 {
            continue;
        }
        let cosine = ((a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (length_a * length_b)).min(1.0).max(-1.0);
        let bevel = 0.18f64.min(length_a * 0.4).min(length_b * 0.4);
        if cosine.acos() < 0.5 || bevel < 0.06 {
            beveled.push(point);
            continue;
        }
        let offset = |d: [f64; 3], length: f64| Point {
            x: point.x + d[0] / length * bevel,
            y: point.y + d[1] / length * bevel,
            z: point.z + d[2] / length * bevel,
        };
        let (p, q) = (offset(a, length_a), offset(b, length_b));
        if !free(p, q) {
            beveled.push(point);
            continue;
        }
        beveled.push(p);
        beveled.push(q);
    }
    let mut out = vec![0.0];
    for (i, p) in beveled.iter().enumerate() {
        if i == 0 || hypot([p.x - beveled[i - 1].x, p.y - beveled[i - 1].y]) > 1e-6 || (p.z - beveled[i - 1].z).abs() > 1e-6 {
            out.extend([p.x, p.y, p.z]);
        }
    }
    out[0] = ((out.len() - 1) / 3) as f64;
    out
}

/// Uscita: [numero di punti, x, y, quota, ...], oppure nullo se non c'è percorso.
#[no_mangle]
pub extern "C" fn layered_search(has_low_cost: u32) -> *const f64 {
    let cost = |z: f64| if has_low_cost != 0 { unsafe { low_cost(z) } } else { 0.0 };
    crate::BUFFER.with(|b| {
        // L'ingresso si sposta fuori dal buffer: l'uscita lo sostituisce.
        let data = std::mem::take(&mut *b.borrow_mut());
        let out = search(&data, &cost)?;
        let mut b = b.borrow_mut();
        *b = out;
        Some(b.as_ptr())
    })
    .unwrap_or(std::ptr::null())
}
