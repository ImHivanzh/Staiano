//! `segmentInsideFloor` di indoor-route.ts con le primitive che usa. I poligoni
//! si caricano una volta; poi ogni controllo passa solo quattro numeri.
use crate::math::hypot;
use std::cell::RefCell;

const EPS: f64 = 1e-7;
const EPSILON: f64 = 1e-9;
const INDEX_CELL_M: f64 = 2.0;

#[derive(Clone, Copy)]
struct P {
    x: f64,
    y: f64,
}

struct Bounds {
    min_x: f64,
    min_y: f64,
    max_x: f64,
    max_y: f64,
}

struct Floor {
    polygons: Vec<Vec<P>>,
    solid: Vec<Vec<P>>,
    bounds: Vec<Bounds>,
    min_x: f64,
    min_y: f64,
    cols: i64,
    rows: i64,
    buckets: Vec<Vec<usize>>,
    stamp: Vec<u32>,
    current: u32,
}

thread_local!(static FLOORS: RefCell<Vec<Floor>> = const { RefCell::new(Vec::new()) });

fn distance(a: P, b: P) -> f64 {
    hypot([b.x - a.x, b.y - a.y])
}

fn point_in_polygon(p: P, polygon: &[P]) -> bool {
    let mut inside = false;
    let mut j = polygon.len().wrapping_sub(1);
    for i in 0..polygon.len() {
        let (a, b) = (polygon[i], polygon[j]);
        if (a.y > p.y) != (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x {
            inside = !inside;
        }
        j = i;
    }
    inside
}

fn line_intersection(a: P, b: P, c: P, d: P) -> Option<P> {
    let (rx, ry) = (b.x - a.x, b.y - a.y);
    let (sx, sy) = (d.x - c.x, d.y - c.y);
    let denominator = rx * sy - ry * sx;
    if denominator.abs() < EPS {
        return None;
    }
    let t = ((c.x - a.x) * sy - (c.y - a.y) * sx) / denominator;
    Some(P { x: a.x + rx * t, y: a.y + ry * t })
}

fn on_segment(p: P, a: P, b: P) -> bool {
    let (vx, vy) = (b.x - a.x, b.y - a.y);
    let length2 = vx * vx + vy * vy;
    let t = if length2 < EPS {
        0.0
    } else {
        (((p.x - a.x) * vx + (p.y - a.y) * vy) / length2).min(1.0).max(0.0)
    };
    distance(P { x: a.x + vx * t, y: a.y + vy * t }, p) < 1e-5
}

fn edges(polygon: &[P]) -> impl Iterator<Item = (P, P)> + '_ {
    (0..polygon.len()).map(move |i| (polygon[i], polygon[(i + 1) % polygon.len()]))
}

fn crosses(a: P, b: P, c: P, d: P) -> Option<P> {
    line_intersection(a, b, c, d).filter(|&hit| on_segment(hit, a, b) && on_segment(hit, c, d))
}

fn cuts_any(a: P, b: P, solid: &[Vec<P>]) -> bool {
    solid.iter().any(|polygon| {
        point_in_polygon(a, polygon)
            || point_in_polygon(b, polygon)
            || edges(polygon).any(|(c, d)| crosses(a, b, c, d).is_some())
    })
}

impl Floor {
    fn new(polygons: Vec<Vec<P>>, solid: Vec<Vec<P>>) -> Floor {
        let bounds: Vec<Bounds> = polygons
            .iter()
            .map(|polygon| {
                let mut b = Bounds {
                    min_x: f64::INFINITY,
                    min_y: f64::INFINITY,
                    max_x: f64::NEG_INFINITY,
                    max_y: f64::NEG_INFINITY,
                };
                for p in polygon {
                    b.min_x = b.min_x.min(p.x);
                    b.min_y = b.min_y.min(p.y);
                    b.max_x = b.max_x.max(p.x);
                    b.max_y = b.max_y.max(p.y);
                }
                b
            })
            .collect();
        let mut min_x = bounds.iter().fold(f64::INFINITY, |m, b| m.min(b.min_x));
        let mut min_y = bounds.iter().fold(f64::INFINITY, |m, b| m.min(b.min_y));
        let mut max_x = bounds.iter().fold(f64::NEG_INFINITY, |m, b| m.max(b.max_x));
        let mut max_y = bounds.iter().fold(f64::NEG_INFINITY, |m, b| m.max(b.max_y));
        if !min_x.is_finite() {
            (min_x, min_y, max_x, max_y) = (0.0, 0.0, 1.0, 1.0);
        }
        let cols = (((max_x - min_x) / INDEX_CELL_M).ceil() + 1.0).max(1.0) as i64;
        let rows = (((max_y - min_y) / INDEX_CELL_M).ceil() + 1.0).max(1.0) as i64;
        let mut buckets = vec![Vec::new(); (cols * rows) as usize];
        let cell = |v: f64, min: f64| ((v - min) / INDEX_CELL_M).floor() as i64;
        for (index, b) in bounds.iter().enumerate() {
            for iy in cell(b.min_y, min_y).max(0)..=cell(b.max_y, min_y).min(rows - 1) {
                for ix in cell(b.min_x, min_x).max(0)..=cell(b.max_x, min_x).min(cols - 1) {
                    buckets[(iy * cols + ix) as usize].push(index);
                }
            }
        }
        let stamp = vec![0; polygons.len()];
        Floor { polygons, solid, bounds, min_x, min_y, cols, rows, buckets, stamp, current: 0 }
    }

    /// Visita una volta i poligoni vicini alla tratta; si ferma se `visit` dice sì.
    fn near(&mut self, a: P, b: P, mut visit: impl FnMut(&[P], &Bounds) -> bool) -> bool {
        self.current += 1;
        let tag = self.current;
        let cell = |v: f64, min: f64, n: i64| (((v - min) / INDEX_CELL_M).floor() as i64).min(n - 1).max(0);
        let (from_x, to_x) = (cell(a.x.min(b.x), self.min_x, self.cols), cell(a.x.max(b.x), self.min_x, self.cols));
        let (from_y, to_y) = (cell(a.y.min(b.y), self.min_y, self.rows), cell(a.y.max(b.y), self.min_y, self.rows));
        for iy in from_y..=to_y {
            for ix in from_x..=to_x {
                for &slot in &self.buckets[(iy * self.cols + ix) as usize] {
                    if self.stamp[slot] == tag {
                        continue;
                    }
                    self.stamp[slot] = tag;
                    if visit(&self.polygons[slot], &self.bounds[slot]) {
                        return true;
                    }
                }
            }
        }
        false
    }

    fn contains(&mut self, p: P) -> bool {
        !self.polygons.is_empty()
            && self.near(p, p, |polygon, b| {
                p.x >= b.min_x - EPSILON
                    && p.x <= b.max_x + EPSILON
                    && p.y >= b.min_y - EPSILON
                    && p.y <= b.max_y + EPSILON
                    && (point_in_polygon(p, polygon) || edges(polygon).any(|(c, d)| on_segment(p, c, d)))
            })
    }

    fn segment_inside(&mut self, a: P, b: P) -> bool {
        if !self.contains(a) || !self.contains(b) || cuts_any(a, b, &self.solid) {
            return false;
        }
        let length = distance(a, b);
        if length < 1e-7 {
            return true;
        }
        let mut cuts = vec![0.0, 1.0];
        self.near(a, b, |polygon, bounds| {
            if a.x.max(b.x) < bounds.min_x - EPSILON
                || a.x.min(b.x) > bounds.max_x + EPSILON
                || a.y.max(b.y) < bounds.min_y - EPSILON
                || a.y.min(b.y) > bounds.max_y + EPSILON
            {
                return false;
            }
            for (c, d) in edges(polygon) {
                if let Some(hit) = crosses(a, b, c, d) {
                    cuts.push(distance(a, hit) / length);
                }
                // Collinear edges must also split coverage, including gaps between rooms.
                for p in [c, d] {
                    if on_segment(p, a, b) {
                        cuts.push(distance(a, p) / length);
                    }
                }
            }
            false
        });
        cuts.sort_by(|x, y| x.total_cmp(y));
        cuts.windows(2).all(|w| {
            let middle = (w[1] + w[0]) / 2.0;
            self.contains(P { x: a.x + (b.x - a.x) * middle, y: a.y + (b.y - a.y) * middle })
        })
    }
}

/// Buffer: [numero poligoni, numero muri pieni, poi per ciascuno: n, x, y, ...].
#[no_mangle]
pub extern "C" fn floor_add() -> usize {
    crate::BUFFER.with(|buffer| {
        let data = buffer.borrow();
        let mut at = 2;
        let mut read = |count: f64| -> Vec<Vec<P>> {
            (0..count as usize)
                .map(|_| {
                    let n = data[at] as usize;
                    at += 1;
                    let polygon = data[at..at + 2 * n].chunks_exact(2).map(|c| P { x: c[0], y: c[1] }).collect();
                    at += 2 * n;
                    polygon
                })
                .collect()
        };
        let polygons = read(data[0]);
        let solid = read(data[1]);
        FLOORS.with(|floors| {
            let mut floors = floors.borrow_mut();
            floors.push(Floor::new(polygons, solid));
            floors.len() - 1
        })
    })
}

#[no_mangle]
pub extern "C" fn floors_clear() {
    FLOORS.with(|floors| floors.borrow_mut().clear());
}

#[no_mangle]
pub extern "C" fn segment_inside_floor(floor: usize, ax: f64, ay: f64, bx: f64, by: f64) -> u32 {
    FLOORS.with(|floors| floors.borrow_mut()[floor].segment_inside(P { x: ax, y: ay }, P { x: bx, y: by }) as u32)
}
