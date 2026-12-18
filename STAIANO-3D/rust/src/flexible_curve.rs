use std::f64::consts::PI;

type V = [f64; 3];

fn add(a: V, b: V) -> V { [a[0] + b[0], a[1] + b[1], a[2] + b[2]] }
fn sub(a: V, b: V) -> V { [a[0] - b[0], a[1] - b[1], a[2] - b[2]] }
fn mul(a: V, s: f64) -> V { [a[0] * s, a[1] * s, a[2] * s] }
fn dot(a: V, b: V) -> f64 { a[0] * b[0] + a[1] * b[1] + a[2] * b[2] }
fn length(a: V) -> f64 { dot(a, a).sqrt() }
fn distance(a: V, b: V) -> f64 { length(sub(a, b)) }
fn normalize(a: V) -> V {
    let l = length(a);
    mul(a, 1.0 / if l == 0.0 { 1.0 } else { l })
}

/// Distanza² minima fra i segmenti a–b e c–d (segment-distance.ts).
fn segment_distance(a: V, b: V, c: V, d: V) -> f64 {
    let (u, v, w) = (sub(b, a), sub(d, c), sub(a, c));
    let (uu, vv, uv, uw, vw) = (dot(u, u), dot(v, v), dot(u, v), dot(u, w), dot(v, w));
    let det = uu * vv - uv * uv;
    let point = |p: V, q: V, dir: V, len: f64| {
        let t = if len != 0.0 { (dot(sub(p, q), dir) / len).clamp(0.0, 1.0) } else { 0.0 };
        let delta = sub(p, add(q, mul(dir, t)));
        dot(delta, delta)
    };
    let mut best = point(a, c, v, vv)
        .min(point(b, c, v, vv))
        .min(point(c, a, u, uu))
        .min(point(d, a, u, uu));
    if det > 1e-12 {
        let s = (uv * vw - vv * uw) / det;
        let t = (uu * vw - uv * uw) / det;
        if (0.0..=1.0).contains(&s) && (0.0..=1.0).contains(&t) {
            let delta = sub(add(a, mul(u, s)), add(c, mul(v, t)));
            best = best.min(dot(delta, delta));
        }
    }
    best
}

#[derive(Clone, Copy)]
struct Segment {
    a: V,
    b: V,
    error: f64,
    start: f64,
    end: f64,
    min: V,
    max: V,
}

fn segment(a: V, b: V, error: f64, start: f64, end: f64) -> Segment {
    let min = [a[0].min(b[0]), a[1].min(b[1]), a[2].min(b[2])];
    let max = [a[0].max(b[0]), a[1].max(b[1]), a[2].max(b[2])];
    Segment { a, b, error, start, end, min, max }
}

fn overlap(a: &Segment, b: &Segment, diameter: f64, tolerance: f64) -> bool {
    // Ignore neighbouring portions of one bend, not entire long runs near that bend.
    if b.end - a.start <= 2.0 * diameter {
        return false;
    }
    let limit = diameter + a.error + b.error - 1e-5;
    for axis in 0..3 {
        if a.min[axis] - b.max[axis] > limit || b.min[axis] - a.max[axis] > limit {
            return false;
        }
    }
    if b.start - a.end >= 2.0 * diameter || (a.end - a.start).max(b.end - b.start) <= tolerance {
        return segment_distance(a.a, a.b, b.a, b.b) < limit * limit;
    }
    let split_a = a.end - a.start >= b.end - b.start;
    let s = if split_a { a } else { b };
    let middle = mul(add(s.a, s.b), 0.5);
    let along = (s.start + s.end) / 2.0;
    let first = segment(s.a, middle, s.error, s.start, along);
    let second = segment(middle, s.b, s.error, along, s.end);
    if split_a {
        overlap(&first, b, diameter, tolerance) || overlap(&second, b, diameter, tolerance)
    } else {
        overlap(a, &first, diameter, tolerance) || overlap(a, &second, diameter, tolerance)
    }
}

enum Piece {
    Line(V, V),
    Bend { center: V, radial: V, tangent: V, angle: f64 },
}

pub fn curve(points: &[V], diameter_mm: f64, minimum: f64, outer: f64) -> Option<Vec<f64>> {
    if !minimum.is_finite() || minimum <= 0.0 || minimum > 2.0 {
        return None;
    }
    attempt(points, diameter_mm, 2.0, minimum, outer)
        .or_else(|| attempt(points, diameter_mm, minimum, minimum, outer))
}

/// `target` e `minimum` sono raggi espressi come multipli del diametro.
fn attempt(points: &[V], diameter_mm: f64, target: f64, minimum: f64, outer: f64) -> Option<Vec<f64>> {
    if !diameter_mm.is_finite() || diameter_mm <= 0.0 {
        return None;
    }
    let mut vertices: Vec<V> = Vec::with_capacity(points.len());
    for &p in points {
        if !p.iter().all(|c| c.is_finite()) {
            return None;
        }
        if vertices.last().map_or(true, |&last| distance(p, last) > 1e-6) {
            vertices.push(p);
        }
    }
    for i in (1..vertices.len().saturating_sub(1)).rev() {
        let a = normalize(sub(vertices[i], vertices[i - 1]));
        let b = normalize(sub(vertices[i + 1], vertices[i]));
        if dot(a, b) > 1.0 - 1e-8 {
            vertices.remove(i);
        }
    }
    let n = vertices.len();
    if n < 2 {
        return None;
    }
    let directions: Vec<V> = vertices.windows(2).map(|w| normalize(sub(w[1], w[0]))).collect();
    let angles: Vec<f64> = (0..n)
        .map(|i| {
            if i > 0 && i < n - 1 {
                dot(directions[i - 1], directions[i]).clamp(-1.0, 1.0).acos()
            } else {
                0.0
            }
        })
        .collect();
    if angles.iter().any(|&a| a > PI - 1e-4) {
        return None;
    }
    let diameter = diameter_mm / 1000.0;
    let trims: Vec<f64> = angles.iter().map(|a| target * diameter * (a / 2.0).tan()).collect();
    let factors: Vec<f64> = (0..n - 1)
        .map(|i| {
            let sum = trims[i] + trims[i + 1];
            (distance(vertices[i], vertices[i + 1]) / if sum == 0.0 { 1.0 } else { sum }).min(1.0)
        })
        .collect();
    let radii: Vec<f64> = (0..n)
        .map(|i| {
            if angles[i] != 0.0 {
                target * diameter * factors[i - 1].min(factors[i])
            } else {
                0.0
            }
        })
        .collect();
    let minimum_physical = (diameter * minimum).max(outer + 0.001);
    if (0..n).any(|i| angles[i] > 1e-6 && radii[i] < minimum_physical - 1e-8) {
        return None;
    }
    let mut pieces = Vec::with_capacity(2 * n);
    let mut cursor = vertices[0];
    for i in 1..n - 1 {
        let (incoming, outgoing) = (directions[i - 1], directions[i]);
        let trim = radii[i] * (angles[i] / 2.0).tan();
        let entry = add(vertices[i], mul(incoming, -trim));
        let exit = add(vertices[i], mul(outgoing, trim));
        if distance(cursor, entry) > 1e-7 {
            pieces.push(Piece::Line(cursor, entry));
        }
        let normal = normalize(add(outgoing, mul(incoming, -dot(incoming, outgoing))));
        let center = add(entry, mul(normal, radii[i]));
        pieces.push(Piece::Bend {
            center,
            radial: sub(entry, center),
            tangent: mul(incoming, radii[i]),
            angle: angles[i],
        });
        cursor = exit;
    }
    if distance(cursor, vertices[n - 1]) > 1e-7 {
        pieces.push(Piece::Line(cursor, vertices[n - 1]));
    }
    // Straight runs stay exact; arc chords have at most 1 mm sagitta, added conservatively to the clearance.
    let tolerance = (diameter / 100.0).min(0.001);
    let mut travelled = 0.0;
    let mut segments = Vec::new();
    for piece in &pieces {
        match *piece {
            Piece::Line(a, b) => {
                let len = distance(a, b);
                segments.push(segment(a, b, 0.0, travelled, travelled + len));
                travelled += len;
            }
            Piece::Bend { center, radial, tangent, angle } => {
                let r = length(radial);
                let len = r * angle;
                let count = (angle / (2.0 * (1.0 - tolerance / r).acos())).ceil().max(1.0) as usize;
                let at = |t: f64| {
                    add(add(center, mul(radial, (t * angle).cos())), mul(tangent, (t * angle).sin()))
                };
                let mut a = at(0.0);
                for k in 0..count {
                    let b = at((k + 1) as f64 / count as f64);
                    segments.push(segment(
                        a,
                        b,
                        tolerance,
                        travelled + len * k as f64 / count as f64,
                        travelled + len * (k + 1) as f64 / count as f64,
                    ));
                    a = b;
                }
                travelled += len;
            }
        }
    }
    for i in 0..segments.len() {
        for j in i + 2..segments.len() {
            if overlap(&segments[i], &segments[j], outer * 2.0, tolerance) {
                return None;
            }
        }
    }
    let minimum_radius = radii.iter().copied().filter(|&r| r > 0.0).fold(f64::INFINITY, f64::min);
    let mut out = vec![minimum_radius, pieces.len() as f64];
    for piece in &pieces {
        match *piece {
            Piece::Line(a, b) => {
                out.push(0.0);
                out.extend(a);
                out.extend(b);
            }
            Piece::Bend { center, radial, tangent, angle } => {
                out.push(1.0);
                out.extend(center);
                out.extend(radial);
                out.extend(tangent);
                out.push(angle);
            }
        }
    }
    Some(out)
}
