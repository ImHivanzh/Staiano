//! Router a congestione negoziata (PathFinder) per i flessibili di un piano.
//! Tutti i tubi insieme: all'inizio possono sovrapporsi, poi le zone contese
//! costano sempre di più. Coordinate interne: [x, y in pianta, quota].
use crate::flexible_curve;
use std::cmp::Ordering;
use std::collections::BinaryHeap;

type V = [f64; 3];

const DIRS: [(i64, i64); 8] = [(1, 0), (1, 1), (0, 1), (-1, 1), (-1, 0), (-1, -1), (0, -1), (1, -1)];
/// Celle percorse a ogni mossa: distanzia le curve di 45° quanto serve al raggio di piega.
const STRIDE: i64 = 3;
const SOFT_CONTACT: f64 = 0.015;
const COLLAR_CONTACT: f64 = 0.25;
const HOSE_SQUEEZE: f64 = 0.005;
/// Passo dei campioni sulla curva vera: lo stesso del controllo collisioni.
const SAMPLE: f64 = 0.025;
/// Margine della verifica finale: i controlli misurano fra un campione e l'altro,
/// il router solo sui campioni; senza margine un contatto da 1 mm sfugge.
const MARGIN: f64 = 0.003;

fn sub(a: V, b: V) -> V { [a[0] - b[0], a[1] - b[1], a[2] - b[2]] }
fn add(a: V, b: V) -> V { [a[0] + b[0], a[1] + b[1], a[2] + b[2]] }
fn mul(a: V, s: f64) -> V { [a[0] * s, a[1] * s, a[2] * s] }
fn dot(a: V, b: V) -> f64 { a[0] * b[0] + a[1] * b[1] + a[2] * b[2] }
fn len(a: V) -> f64 { dot(a, a).sqrt() }

fn point_box(p: V, b: &Body) -> f64 {
    let d = sub(p, b.center);
    (0..3).map(|i| (dot(d, b.axes[i]).abs() - b.half[i]).max(0.0).powi(2)).sum::<f64>().sqrt()
}

fn point_segment(p: V, a: V, b: V) -> f64 {
    let d = sub(b, a);
    let l = dot(d, d);
    let t = if l > 0.0 { (dot(sub(p, a), d) / l).clamp(0.0, 1.0) } else { 0.0 };
    len(sub(p, add(a, mul(d, t))))
}

/// Distanza punto–triangolo (proiezione sul piano, altrimenti lati).
fn point_triangle(p: V, t: &[V; 3]) -> f64 {
    let (ab, ac, ap) = (sub(t[1], t[0]), sub(t[2], t[0]), sub(p, t[0]));
    let (d00, d01, d11, d20, d21) = (dot(ab, ab), dot(ab, ac), dot(ac, ac), dot(ap, ab), dot(ap, ac));
    let det = d00 * d11 - d01 * d01;
    if det.abs() > 1e-18 {
        let v = (d11 * d20 - d01 * d21) / det;
        let w = (d00 * d21 - d01 * d20) / det;
        if v >= 0.0 && w >= 0.0 && v + w <= 1.0 {
            return len(sub(ap, add(mul(ab, v), mul(ac, w))));
        }
    }
    point_segment(p, t[0], t[1]).min(point_segment(p, t[1], t[2])).min(point_segment(p, t[2], t[0]))
}

/// Quota del triangolo sopra (x, y), se la verticale lo attraversa.
fn triangle_height(t: &[V; 3], x: f64, y: f64) -> Option<f64> {
    let det = (t[1][1] - t[2][1]) * (t[0][0] - t[2][0]) + (t[2][0] - t[1][0]) * (t[0][1] - t[2][1]);
    if det.abs() < 1e-12 {
        return None;
    }
    let a = ((t[1][1] - t[2][1]) * (x - t[2][0]) + (t[2][0] - t[1][0]) * (y - t[2][1])) / det;
    let b = ((t[2][1] - t[0][1]) * (x - t[2][0]) + (t[0][0] - t[2][0]) * (y - t[2][1])) / det;
    let c = 1.0 - a - b;
    (a >= -1e-9 && b >= -1e-9 && c >= -1e-9).then(|| a * t[0][2] + b * t[1][2] + c * t[2][2])
}

#[derive(Clone)]
struct Body {
    center: V,
    axes: [V; 3],
    half: V,
}

#[derive(Clone)]
enum Shape {
    Box(Body),
    Triangle([V; 3]),
}

#[derive(Clone)]
struct Obstacle {
    shape: Shape,
    id: u32,
    /// Controsoffitto: il collare ci poggia, il contatto vicino agli estremi è ammesso.
    ceiling: bool,
}

#[derive(Clone)]
struct Duct {
    r: f64,
    tight: f64,
    min_factor: f64,
    diameter_mm: f64,
    start: V,
    from: V,
    to: V,
    end: V,
    start_ids: Vec<u32>,
    end_ids: Vec<u32>,
    /// Corpi d'arrivo veri (non i pannelli del vano cavo): solo questi si toccano di 15 mm.
    end_soft: Vec<u32>,
    /// Raccordi alternativi (dritto più lungo dal collare), in ordine di preferenza.
    leads: Vec<(V, V)>,
    /// Discesa verticale nel collare: si accende solo per chi non passa in piano.
    descend: bool,
    /// Curve di 90° sul raccordo d'uscita e all'arrivo: ultima risorsa.
    sharp: bool,
    /// Ventaglio: corsie dritte, le diagonali costano molto di più.
    fan: bool,
    /// Celle in pianta ammesse (stanze scelte); vuoto = tutte.
    mask: Vec<bool>,
}

struct Grid {
    cell: f64,
    min: V,
    n: [i64; 3],
}

impl Grid {
    fn size(&self) -> usize {
        (self.n[0] * self.n[1] * self.n[2]) as usize
    }
    fn index(&self, c: [i64; 3]) -> Option<usize> {
        (0..3)
            .all(|i| c[i] >= 0 && c[i] < self.n[i])
            .then(|| ((c[2] * self.n[1] + c[1]) * self.n[0] + c[0]) as usize)
    }
    fn cell_of(&self, p: V) -> [i64; 3] {
        std::array::from_fn(|i| ((p[i] - self.min[i]) / self.cell).floor() as i64)
    }
    fn center(&self, c: [i64; 3]) -> V {
        std::array::from_fn(|i| self.min[i] + (c[i] as f64 + 0.5) * self.cell)
    }
    fn coords(&self, index: usize) -> [i64; 3] {
        let i = index as i64;
        [i % self.n[0], i / self.n[0] % self.n[1], i / (self.n[0] * self.n[1])]
    }
    /// Visita le celle il cui centro sta nel riquadro.
    fn each(&self, low: V, high: V, mut visit: impl FnMut(usize, V)) {
        let a = self.cell_of(low);
        let b = self.cell_of(high);
        for z in a[2].max(0)..=b[2].min(self.n[2] - 1) {
            for y in a[1].max(0)..=b[1].min(self.n[1] - 1) {
                for x in a[0].max(0)..=b[0].min(self.n[0] - 1) {
                    let i = ((z * self.n[1] + y) * self.n[0] + x) as usize;
                    visit(i, self.center([x, y, z]));
                }
            }
        }
    }
}

/// Per ogni cella gli ostacoli vicini e la loro distanza: si calcola una volta sola.
struct Scene {
    grid: Grid,
    obstacles: Vec<Obstacle>,
    near: Vec<Vec<(u32, f32)>>,
    /// Quota del controsoffitto più basso sopra ogni colonna (-infinito = nessuno):
    /// sotto c'è la stanza, il tubo non ci passa (nel foro di un finto pilastro sì).
    ceiling_z: Vec<f64>,
}

impl Scene {
    fn new(grid: Grid, obstacles: Vec<Obstacle>, reach: f64) -> Scene {
        let mut near = vec![Vec::new(); grid.size()];
        for (k, o) in obstacles.iter().enumerate() {
            let (low, high) = match &o.shape {
                Shape::Box(b) => {
                    let extent: V = std::array::from_fn(|i| (0..3).map(|a| b.axes[a][i].abs() * b.half[a]).sum());
                    (sub(b.center, extent), add(b.center, extent))
                }
                Shape::Triangle(t) => (
                    std::array::from_fn(|i| t[0][i].min(t[1][i]).min(t[2][i])),
                    std::array::from_fn(|i| t[0][i].max(t[1][i]).max(t[2][i])),
                ),
            };
            grid.each(sub(low, [reach; 3]), add(high, [reach; 3]), |i, p| {
                let d = match &o.shape {
                    Shape::Box(b) => point_box(p, b),
                    Shape::Triangle(t) => point_triangle(p, t),
                };
                if d < reach {
                    near[i].push((k as u32, d as f32));
                }
            });
        }
        let mut ceiling_z = vec![f64::NEG_INFINITY; (grid.n[0] * grid.n[1]) as usize];
        for o in obstacles.iter().filter(|o| o.ceiling) {
            let Shape::Triangle(t) = &o.shape else { continue };
            let low: V = std::array::from_fn(|i| t[0][i].min(t[1][i]).min(t[2][i]));
            let high: V = std::array::from_fn(|i| t[0][i].max(t[1][i]).max(t[2][i]));
            let (a, b) = (grid.cell_of(low), grid.cell_of(high));
            for y in a[1].max(0)..=b[1].min(grid.n[1] - 1) {
                for x in a[0].max(0)..=b[0].min(grid.n[0] - 1) {
                    let c = grid.center([x, y, 0]);
                    if let Some(z) = triangle_height(t, c[0], c[1]) {
                        let k = (y * grid.n[0] + x) as usize;
                        ceiling_z[k] = if ceiling_z[k].is_finite() { ceiling_z[k].min(z) } else { z };
                    }
                }
            }
        }
        Scene { grid, obstacles, near, ceiling_z }
    }

    /// `None` = occupata; altrimenti quanto il tubo si deve ovalizzare (0 = libero).
    /// Distanze del centro cella: veloce, per la ricerca.
    fn squeeze(&self, duct: &Duct, i: usize, p: V) -> Option<f64> {
        self.squeeze_at(duct, i, p, false, None)
    }

    /// Distanze misurate nel punto: per validare la curva vera (i bordi sottili,
    /// come il foro del controsoffitto, sbagliano di centimetri al centro cella).
    fn squeeze_exact(&self, duct: &Duct, i: usize, p: V) -> Option<f64> {
        self.squeeze_at(duct, i, p, true, None)
    }

    /// `along`: metri di tubo dalla bocca e fino alla bocca d'arrivo, se noti
    /// (sulla curva vera): la zona del collare si misura lungo il tubo, come nei controlli.
    fn squeeze_at(&self, duct: &Duct, i: usize, p: V, exact: bool, along: Option<(f64, f64)>) -> Option<f64> {
        let collar = duct.r + COLLAR_CONTACT;
        let (at_start, at_end) = match along {
            Some((from, to)) => (from <= collar - 2.0 * SAMPLE, to <= collar - 2.0 * SAMPLE),
            None => (len(sub(p, duct.start)) <= collar, len(sub(p, duct.end)) <= collar),
        };
        let column = i % (self.grid.n[0] * self.grid.n[1]) as usize;
        if !at_start && !at_end && p[2] < self.ceiling_z[column] {
            return None;
        }
        let mut worst: f64 = 0.0;
        for &(k, d) in &self.near[i] {
            let o = &self.obstacles[k as usize];
            let d = if exact {
                match &o.shape {
                    Shape::Box(b) => point_box(p, b),
                    Shape::Triangle(t) => point_triangle(p, t),
                }
            } else {
                d as f64
            };
            let soft = if duct.end_soft.contains(&o.id) { SOFT_CONTACT } else { 0.0 };
            if d >= duct.r - soft {
                continue;
            }
            if (at_start && (o.ceiling || duct.start_ids.contains(&o.id)))
                || (at_end && (o.ceiling || duct.end_ids.contains(&o.id)))
            {
                continue;
            }
            if d < duct.tight - soft + if exact { MARGIN } else { 0.0 } {
                return None;
            }
            worst = worst.max(duct.r - soft - d);
        }
        Some(worst)
    }
}

#[derive(PartialEq)]
struct Node(f64, usize);
impl Eq for Node {}
impl Ord for Node {
    fn cmp(&self, other: &Self) -> Ordering {
        other.0.total_cmp(&self.0).then_with(|| other.1.cmp(&self.1))
    }
}
impl PartialOrd for Node {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

struct Congestion {
    occupancy: Vec<u16>,
    history: Vec<f32>,
    pressure: f64,
}

impl Congestion {
    fn factor(&self, i: usize) -> f64 {
        (1.0 + self.history[i] as f64) * (1.0 + self.pressure * self.occupancy[i] as f64)
    }
}

struct Search {
    /// Nodi esplorabili prima di arrendersi.
    limit: usize,
    cost: Vec<f32>,
    previous: Vec<u32>,
    touched: Vec<usize>,
    /// Ovalizzazione per cella durante una ricerca (NaN = da calcolare, -1 = occupata):
    /// le 8 direzioni ripassano sulle stesse celle, la si calcola una volta sola.
    squeezed: Vec<f32>,
    squeezed_touched: Vec<usize>,
}

impl Search {
    fn new(limit: usize, cells: usize) -> Search {
        Search { limit, cost: vec![f32::INFINITY; cells * 8 + 1], previous: vec![0; cells * 8 + 1], touched: Vec::new(), squeezed: vec![f32::NAN; cells], squeezed_touched: Vec::new() }
    }
}

fn heading(d: V) -> usize {
    let angle = d[1].atan2(d[0]);
    ((angle / std::f64::consts::FRAC_PI_4).round() as i64).rem_euclid(8) as usize
}

fn turn(a: usize, b: usize) -> usize {
    let d = (a + 8 - b) % 8;
    d.min(8 - d)
}

/// Costo della colonna fra lo spigolo e il raccordo, traffico compreso; `None` = occupata.
fn column_cost(scene: &Scene, duct: &Duct, traffic: &Congestion, a: V, b: V) -> Option<f64> {
    let n = (len(sub(b, a)) / (scene.grid.cell * 0.5)).ceil().max(1.0) as usize;
    let mut factor = 0.0;
    for k in 0..=n {
        let p = add(a, mul(sub(b, a), k as f64 / n as f64));
        let i = scene.grid.index(scene.grid.cell_of(p))?;
        factor += traffic.factor(i) * if scene.squeeze(duct, i, p)? > 0.0 { 6.0 } else { 1.0 };
    }
    Some(len(sub(b, a)) * factor / (n + 1) as f64)
}

/// Quota minima dell'arrivo sopra una discesa: la curva verso il basso ha un
/// raggio minimo, e l'arco non deve scendere sotto il controsoffitto fuori dal
/// foro (distanza dal bordo misurata all'indietro lungo la direzione d'arrivo).
fn drop_top(scene: &Scene, duct: &Duct, goal: V, dir: usize) -> f64 {
    let g = &scene.grid;
    // Raggio minimo di catalogo: la ricerca non deve escludere arrivi possibili;
    // se la curva vera (due diametri quando ci sta) tocca, lo dice la verifica.
    let bend = (duct.diameter_mm / 1000.0 * duct.min_factor).max(duct.r + 0.001);
    let (dx, dy) = DIRS[dir];
    let norm = (dx as f64).hypot(dy as f64);
    let mut need = f64::NEG_INFINITY;
    let mut d = 0.0;
    while d <= bend + g.cell {
        let at = [goal[0] - dx as f64 / norm * d, goal[1] - dy as f64 / norm * d, 0.0];
        let c = g.cell_of(at);
        if c[0] >= 0 && c[1] >= 0 && c[0] < g.n[0] && c[1] < g.n[1] {
            let ceiling = scene.ceiling_z[(c[1] * g.n[0] + c[0]) as usize];
            if ceiling.is_finite() {
                let rise = if d < bend { bend - (bend * bend - (bend - d).powi(2)).sqrt() } else { 0.0 };
                need = need.max(ceiling + duct.r + rise);
            }
        }
        d += g.cell * 0.5;
    }
    need
}

/// A* da `from` a `to`; lo stato è cella + direzione, così il tubo non inverte mai.
/// Perché la ricerca fallisce: va negli avvisi e guida i tentativi successivi.
#[derive(Clone, Copy)]
enum Fail {
    /// Il raccordo d'uscita è dentro un ostacolo.
    Start = 1,
    /// Il raccordo d'arrivo è dentro un ostacolo.
    Goal = 2,
    /// Troppi nodi esplorati.
    Limit = 3,
    /// Nessuna strada nella griglia.
    Closed = 4,
    /// Strada trovata ma la curva vera non si piega.
    Bend = 5,
}

fn point_free(scene: &Scene, duct: &Duct, p: V) -> bool {
    scene.grid.index(scene.grid.cell_of(p)).is_some_and(|i| scene.squeeze(duct, i, p).is_some())
}

/// Il raccordo è murato: dalle celle libere vicine non si esce di mezzo metro.
/// Così un collare contro il muro non costa 400 000 nodi di ricerca a vuoto.
fn sealed(scene: &Scene, duct: &Duct, p: V) -> bool {
    let g = &scene.grid;
    let start = g.cell_of(p);
    let reach = (0.5 / g.cell).ceil() as i64;
    let mut seen = std::collections::HashSet::new();
    let mut queue = std::collections::VecDeque::from([start]);
    seen.insert(start);
    while let Some(c) = queue.pop_front() {
        if (0..3).any(|a| (c[a] - start[a]).abs() >= reach) {
            return false;
        }
        for (a, d) in [(0, 1), (0, -1), (1, 1), (1, -1), (2, 1), (2, -1)] {
            let mut n = c;
            n[a] += d;
            let Some(i) = g.index(n) else { continue };
            if (!duct.mask.is_empty() && !duct.mask[(n[1] * g.n[0] + n[0]) as usize]) || seen.contains(&n) {
                continue;
            }
            seen.insert(n);
            if scene.squeeze(duct, i, g.center(n)).is_some() {
                queue.push_back(n);
            }
        }
    }
    true
}

/// Strato di fattibilità: esiste almeno una catena di celle libere fra un raccordo
/// d'uscita e la zona d'arrivo? Riempimento da entrambi i lati, a 26 vicini (ogni
/// passo della ricerca, anche in diagonale o in salita, attraversa celle vicine e
/// libere), senza traffico, curve né budget: è più largo della ricerca, quindi un
/// `false` dimostra che nessuna variante su questa griglia può riuscire. Costa
/// millisecondi invece dei secondi di una ricerca che esaurisce i nodi.
/// `drop`: arrivo anche per discesa, la colonna sopra il raccordo a qualunque quota.
fn reachable(scene: &Scene, duct: &Duct, leads: &[(V, V)], drop: bool) -> bool {
    let g = &scene.grid;
    let free = |c: [i64; 3]| -> Option<usize> {
        let i = g.index(c)?;
        if !duct.mask.is_empty() && !duct.mask[(c[1] * g.n[0] + c[0]) as usize] {
            return None;
        }
        scene.squeeze(duct, i, g.center(c)).map(|_| i)
    };
    // 1 = lato partenza, 2 = lato arrivo.
    let mut seen = vec![0u8; g.size()];
    let mut fronts: [std::collections::VecDeque<[i64; 3]>; 2] = Default::default();
    for &(from, to) in leads {
        // La ricerca parte dalla cella del raccordo anche se occupata (ovalizzazione al collare).
        let start = g.cell_of(from);
        let goal = g.cell_of(to);
        let near = |c: [i64; 3]| (c[0] - goal[0]).abs() <= STRIDE && (c[1] - goal[1]).abs() <= STRIDE && (drop || (c[2] - goal[2]).abs() <= 1);
        if near(start) {
            return true;
        }
        if let Some(i) = g.index(start) {
            if seen[i] == 0 {
                seen[i] = 1;
                fronts[0].push_back(start);
            }
        }
        let (low, high) = if drop { (0, g.n[2] - 1) } else { (goal[2] - 1, goal[2] + 1) };
        for x in goal[0] - STRIDE..=goal[0] + STRIDE {
            for y in goal[1] - STRIDE..=goal[1] + STRIDE {
                for z in low..=high {
                    let c = [x, y, z];
                    let Some(i) = free(c) else { continue };
                    if seen[i] == 1 {
                        return true;
                    }
                    if seen[i] == 0 {
                        seen[i] = 2;
                        fronts[1].push_back(c);
                    }
                }
            }
        }
    }
    // Si allarga sempre il lato più piccolo: chi resta chiuso finisce presto.
    loop {
        let side = if fronts[0].len() <= fronts[1].len() { 0 } else { 1 };
        let Some(c) = fronts[side].pop_front() else { return false };
        let mark = side as u8 + 1;
        for dx in -1..=1i64 {
            for dy in -1..=1i64 {
                for dz in -1..=1i64 {
                    if dx == 0 && dy == 0 && dz == 0 {
                        continue;
                    }
                    let n = [c[0] + dx, c[1] + dy, c[2] + dz];
                    let Some(i) = free(n) else { continue };
                    match seen[i] {
                        0 => {
                            seen[i] = mark;
                            fronts[side].push_back(n);
                        }
                        m if m != mark => return true,
                        _ => {}
                    }
                }
            }
        }
    }
}

fn search(scene: &Scene, duct: &Duct, traffic: &Congestion, s: &mut Search) -> Result<Vec<V>, Fail> {
    if sealed(scene, duct, duct.from) {
        return Err(Fail::Start);
    }
    if sealed(scene, duct, duct.to) {
        return Err(Fail::Goal);
    }
    // La ricerca parte comunque: vicino al collare il tubo può ovalizzarsi. Il
    // raccordo dentro un ostacolo serve solo a spiegare perché non si è trovato nulla.
    found(scene, duct, traffic, s).map_err(|why| {
        if !point_free(scene, duct, duct.from) {
            Fail::Start
        } else if !point_free(scene, duct, duct.to) {
            Fail::Goal
        } else {
            why
        }
    })
}

fn found(scene: &Scene, duct: &Duct, traffic: &Congestion, s: &mut Search) -> Result<Vec<V>, Fail> {
    let g = &scene.grid;
    for &slot in &s.touched {
        s.cost[slot] = f32::INFINITY;
    }
    s.touched.clear();
    for &cell in &s.squeezed_touched {
        s.squeezed[cell] = f32::NAN;
    }
    s.squeezed_touched.clear();
    let start_cell = g.cell_of(duct.from);
    let goal = duct.to;
    let goal_cell = g.cell_of(goal);
    let out = heading(sub(duct.from, duct.start));
    let into = heading(sub(duct.end, duct.to));
    // Collare verticale (macchina o bocchetta sotto, in un finto pilastro): non ha
    // una direzione in pianta; ci si arriva con una discesa dritta, a qualunque quota.
    // Anche un collare orizzontale sotto il controsoffitto (bocchetta a parete alta):
    // si scende dritti sopra il raccordo e si piega nel collare.
    let vertical = (duct.end[0] - goal[0]).hypot(duct.end[1] - goal[1]) < 0.02;
    let drop = duct.descend.then(|| if vertical { (goal[2] - duct.end[2]).signum() } else { 1.0 });
    let rise = if drop.is_some() { 0.0 } else { 0.8 };
    let heuristic = |p: V| (((p[0] - goal[0]).powi(2) + (p[1] - goal[1]).powi(2)).sqrt() + rise * (p[2] - goal[2]).abs()) * 1.15;
    let mut open = BinaryHeap::new();
    let first = g.index(start_cell).ok_or(Fail::Start)? * 8 + out;
    s.cost[first] = 0.0;
    s.previous[first] = u32::MAX;
    s.touched.push(first);
    open.push(Node(heuristic(g.center(start_cell)), first));
    let mut expanded = 0;
    let arrival = g.size() * 8;
    s.cost[arrival] = f32::INFINITY;
    s.touched.push(arrival);
    while let Some(Node(score, popped)) = open.pop() {
        // L'arrivo per discesa è il nodo da cui è partita la colonna più conveniente.
        let slot = if popped == arrival { s.previous[arrival] as usize } else { popped };
        let (at, dir) = (slot / 8, slot % 8);
        let c = g.coords(at);
        let p = g.center(c);
        let cost = s.cost[slot] as f64;
        if popped != arrival && score > cost + heuristic(p) + 1e-4 {
            continue;
        }
        expanded += 1;
        if expanded > s.limit {
            return Err(Fail::Limit);
        }
        let near = (c[0] - goal_cell[0]).abs() <= STRIDE && (c[1] - goal_cell[1]).abs() <= STRIDE;
        let above = [goal[0], goal[1], p[2]];
        if let (Some(side), true, false) = (drop, near, popped == arrival) {
            if (p[2] - goal[2]) * side >= 0.0 && (side < 0.0 || p[2] >= drop_top(scene, duct, goal, dir)) {
                if let Some(column) = column_cost(scene, duct, traffic, above, goal) {
                    let total = cost + column;
                    if total < s.cost[arrival] as f64 {
                        s.cost[arrival] = total as f32;
                        s.previous[arrival] = slot as u32;
                        open.push(Node(total, arrival));
                    }
                }
            }
        }
        let flat_arrival = near && (c[2] - goal_cell[2]).abs() <= 1 && turn(dir, into) <= if duct.sharp { 2 } else { 1 };
        let arrived = match drop {
            Some(_) => popped == arrival || (!vertical && flat_arrival),
            None => flat_arrival,
        };
        if arrived {
            let mut path = vec![duct.to];
            let mut slot = slot;
            // Lo spigolo sopra il collare prende il posto dell'ultima cella.
            if drop.is_some() && (p[2] - goal[2]).abs() > g.cell {
                path.push(above);
                if s.previous[slot] != u32::MAX {
                    slot = s.previous[slot] as usize;
                }
            }
            while s.previous[slot] != u32::MAX {
                path.push(g.center(g.coords(slot / 8)));
                slot = s.previous[slot] as usize;
            }
            path.push(duct.from);
            path.reverse();
            return Ok(path);
        }
        // Sul raccordo d'uscita si può girare di 90° (un muro subito davanti): la
        // curva vera lo ammette se il dritto dal collare basta, lo dice la verifica.
        let turns: &[usize] = if slot == first && duct.sharp { &[0, 1, 7, 2, 6] } else { &[0, 1, 7] };
        for next_dir in turns.iter().map(|t| (dir + t) % 8) {
            let (dx, dy) = DIRS[next_dir];
            let diagonal = dx != 0 && dy != 0;
            let steps = if diagonal { STRIDE - 1 } else { STRIDE };
            let flat = steps as f64 * g.cell * if diagonal { std::f64::consts::SQRT_2 } else { 1.0 };
            for dz in [0i64, -1, 1] {
                let mut factor = 0.0;
                let mut free = true;
                let mut next = 0;
                for k in 1..=steps {
                    let z = c[2] + (dz as f64 * k as f64 / steps as f64).round() as i64;
                    let q = [c[0] + dx * k, c[1] + dy * k, z];
                    let Some(i) = g.index(q) else {
                        free = false;
                        break;
                    };
                    if !duct.mask.is_empty() && !duct.mask[(q[1] * g.n[0] + q[0]) as usize] {
                        free = false;
                        break;
                    }
                    let mut known = s.squeezed[i];
                    if known.is_nan() {
                        known = scene.squeeze(duct, i, g.center(q)).map_or(-1.0, |v| v as f32);
                        s.squeezed[i] = known;
                        s.squeezed_touched.push(i);
                    }
                    if known < 0.0 {
                        free = false;
                        break;
                    }
                    let squeeze = known as f64;
                    // L'ovalizzazione si usa solo quando non c'è un percorso pulito.
                    factor += traffic.factor(i) * if squeeze > 0.0 { 6.0 } else { 1.0 };
                    next = i;
                }
                if !free {
                    continue;
                }
                let step = flat * if diagonal { if duct.fan { 4.0 } else { 1.1 } } else { 1.0 } + 0.8 * dz.abs() as f64 * g.cell;
                // Salire sopra i collari (scavalcare travi, plenum, finti pilastri) costa:
                // a parità di pulizia vince chi resta basso più a lungo.
                let lane = duct.from[2].max(duct.to[2]) + 0.02;
                let climb = 0.8 * flat * ((p[2] + g.center(g.coords(next))[2]) / 2.0 - lane).max(0.0);
                let total = cost + step * factor / steps as f64 + climb + 0.225 * turn(dir, next_dir) as f64;
                let slot_next = next * 8 + next_dir;
                if total + 1e-6 >= s.cost[slot_next] as f64 {
                    continue;
                }
                if s.cost[slot_next].is_infinite() {
                    s.touched.push(slot_next);
                }
                s.cost[slot_next] = total as f32;
                s.previous[slot_next] = slot as u32;
                open.push(Node(total + heuristic(g.center(g.coords(next))), slot_next));
            }
        }
    }
    Err(Fail::Closed)
}

/// Campioni della curva reale di [bocca, raccordo, ..., raccordo, bocca].
fn curve_samples(duct: &Duct, path: &[V]) -> Option<Vec<V>> {
    let mut points = vec![[duct.start[0], duct.start[2], duct.start[1]]];
    points.extend(path.iter().map(|p| [p[0], p[2], p[1]]));
    points.push([duct.end[0], duct.end[2], duct.end[1]]);
    let out = flexible_curve::curve(&points, duct.diameter_mm, duct.min_factor, duct.r)?;
    let mut samples = Vec::new();
    let v = |i: usize| [out[i], out[i + 1], out[i + 2]];
    let mut i = 2;
    for _ in 0..out[1] as usize {
        if out[i] == 0.0 {
            let (a, b) = (v(i + 1), v(i + 4));
            let n = (len(sub(b, a)) / SAMPLE).ceil().max(1.0) as usize;
            samples.extend((0..n).map(|k| add(a, mul(sub(b, a), k as f64 / n as f64))));
            i += 7;
        } else {
            let (center, radial, tangent, angle) = (v(i + 1), v(i + 4), v(i + 7), out[i + 10]);
            let n = (len(radial) * angle / SAMPLE).ceil().max(2.0) as usize;
            samples.extend((0..n).map(|k| {
                let t = angle * k as f64 / n as f64;
                add(center, add(mul(radial, t.cos()), mul(tangent, t.sin())))
            }));
            i += 11;
        }
    }
    // Da [x, quota, y] a [x, y, quota].
    let mut samples: Vec<V> = samples.into_iter().map(|p| [p[0], p[2], p[1]]).collect();
    samples.push(duct.end);
    Some(samples)
}

fn segment_clear(scene: &Scene, duct: &Duct, traffic: &Congestion, a: V, b: V) -> bool {
    let n = (len(sub(b, a)) / (scene.grid.cell * 0.5)).ceil().max(1.0) as usize;
    (0..=n).all(|k| {
        let p = add(a, mul(sub(b, a), k as f64 / n as f64));
        let c = scene.grid.cell_of(p);
        scene.grid.index(c).is_some_and(|i| {
            (duct.mask.is_empty() || duct.mask[(c[1] * scene.grid.n[0] + c[0]) as usize])
                && traffic.occupancy[i] == 0
                && scene.squeeze_exact(duct, i, p) == Some(0.0)
        })
    })
}

fn samples_blocked(scene: &Scene, duct: &Duct, samples: &[V]) -> usize {
    let mut walked = vec![0.0; samples.len()];
    for k in 1..samples.len() {
        walked[k] = walked[k - 1] + len(sub(samples[k], samples[k - 1]));
    }
    let total = walked.last().copied().unwrap_or(0.0);
    samples
        .iter()
        .zip(&walked)
        .filter(|&(&p, &s)| {
            scene
                .grid
                .index(scene.grid.cell_of(p))
                .is_some_and(|i| scene.squeeze_at(duct, i, p, true, Some((s, total - s))).is_none())
        })
        .count()
}

/// Unisce i tratti dritti e salta i vertici più vicini di `shortest` al precedente.
fn without_short_legs(path: &[V], shortest: f64) -> Vec<V> {
    let mut out = vec![path[0]];
    for i in 1..path.len() - 1 {
        let (a, p, b) = (*out.last().unwrap(), path[i], path[i + 1]);
        if len(sub(p, a)) < shortest || point_segment(p, a, b) < 0.005 {
            continue;
        }
        out.push(p);
    }
    out.push(path[path.len() - 1]);
    out
}

/// Toglie i gradini della griglia; la validazione è sempre sulla curva vera.
fn smooth(scene: &Scene, duct: &Duct, traffic: &Congestion, raw: &[V]) -> Option<(Vec<V>, Vec<V>)> {
    let mut best: Option<(usize, Vec<V>, Vec<V>)> = None;
    // I centri di cella accanto ai raccordi creano gradini di pochi centimetri, non curvabili.
    let last = raw.len() - 1;
    let trimmed: Vec<V> = raw
        .iter()
        .enumerate()
        .filter(|&(k, &p)| k == 0 || k == last || (len(sub(p, duct.from)) > 0.25 && len(sub(p, duct.to)) > 0.25))
        .map(|(_, &p)| p)
        .collect();
    let raw = &trimmed[..];
    for window in [usize::MAX, 12, 6, 3, 1] {
        let mut path = vec![raw[0]];
        let mut i = 0;
        while i + 1 < raw.len() {
            let mut next = i.saturating_add(window).min(raw.len() - 1);
            while next > i + 1 && !segment_clear(scene, duct, traffic, raw[i], raw[next]) {
                next -= 1;
            }
            path.push(raw[next]);
            i = next;
        }
        // Due passi: prima i vertici così come sono, poi senza i tratti troppo corti.
        let Some((path, samples)) = [0.0, 0.15, 0.3, 0.5].iter().find_map(|&shortest| {
            let path = without_short_legs(&path, shortest);
            curve_samples(duct, &path).map(|samples| (path, samples))
        }) else {
            continue;
        };
        let blocked = samples_blocked(scene, duct, &samples);
        if best.as_ref().map_or(true, |b| blocked < b.0) {
            best = Some((blocked, path, samples));
        }
        if blocked == 0 {
            break;
        }
    }
    best.map(|(blocked, path, samples)| if blocked > 0 { nudge(scene, duct, path, samples, blocked) } else { (path, samples) })
}

/// La curva vera tocca un ostacolo (spesso dove piega: lo spigolo di un foro o di
/// una trave): sposta i vertici di pochi centimetri finché smette di toccare.
fn nudge(scene: &Scene, duct: &Duct, mut path: Vec<V>, mut samples: Vec<V>, mut blocked: usize) -> (Vec<V>, Vec<V>) {
    const STEPS: [f64; 4] = [0.02, 0.04, 0.07, 0.12];
    for _ in 0..4 {
        let mut improved = false;
        for k in 1..path.len().saturating_sub(1) {
            for step in STEPS {
                for axis in [2, 0, 1] {
                    for sign in [1.0, -1.0] {
                        let mut moved = path.clone();
                        moved[k][axis] += sign * step;
                        // La colonna di una discesa resta sopra il collare.
                        if axis < 2 && k + 1 == path.len() - 1 && (path[k][0] - path[k + 1][0]).hypot(path[k][1] - path[k + 1][1]) < 0.02 {
                            moved[k + 1][axis] = path[k + 1][axis];
                        }
                        let Some(next) = curve_samples(duct, &moved) else { continue };
                        let after = samples_blocked(scene, duct, &next);
                        if after < blocked {
                            (path, samples, blocked) = (moved, next, after);
                            improved = true;
                        }
                        if blocked == 0 {
                            return (path, samples);
                        }
                    }
                }
            }
        }
        if !improved {
            break;
        }
    }
    (path, samples)
}

fn stamp(scene: &Scene, occupancy: &mut [u16], samples: &[V], reach: f64, delta: i32) {
    let g = &scene.grid;
    let mut cells = Vec::new();
    for &p in samples {
        g.each(sub(p, [reach; 3]), add(p, [reach; 3]), |i, c| {
            if len(sub(c, p)) < reach {
                cells.push(i);
            }
        });
    }
    cells.sort_unstable();
    cells.dedup();
    for i in cells {
        occupancy[i] = (occupancy[i] as i32 + delta).max(0) as u16;
    }
}

/// Punto di compenetrazione fra due tubi, se c'è.
fn touching(a: &[V], b: &[V], limit: f64) -> Vec<V> {
    a.windows(2)
        .filter(|s| b.iter().any(|&p| point_segment(p, s[0], s[1]) < limit))
        .map(|s| s[0])
        .collect()
}

/// Spostamenti della griglia (in celle) per chi non passa nella griglia principale.
const OFFSETS: [V; 3] = [[0.0, 0.0, 0.5], [0.5, 0.5, 0.0], [0.5, 0.5, 0.5]];

/// Maschera delle stanze ammesse riportata sulle colonne di un'altra griglia.
fn remap_mask(from: &Grid, to: &Grid, mask: &[bool]) -> Vec<bool> {
    if mask.is_empty() {
        return Vec::new();
    }
    (0..to.n[1])
        .flat_map(|y| (0..to.n[0]).map(move |x| (x, y)))
        .map(|(x, y)| {
            let c = from.cell_of(to.center([x, y, 0]));
            c[0] >= 0 && c[1] >= 0 && c[0] < from.n[0] && c[1] < from.n[1] && mask[(c[1] * from.n[0] + c[0]) as usize]
        })
        .collect()
}

/// Conflitti pesati (tubo–tubo 1, tubo fisso 2, ostacolo 4) e punti contesi di ogni tubo.
fn judge(scene: &Scene, ducts: &[Duct], fixed: &[(f64, Vec<V>)], routes: &[Option<(Vec<V>, Vec<V>)>]) -> (usize, Vec<Vec<V>>) {
    let mut conflicts = 0;
    let mut contested = vec![Vec::new(); ducts.len()];
    for i in 0..ducts.len() {
        let Some((_, a)) = &routes[i] else { continue };
        for (j, other) in routes.iter().enumerate() {
            if let (true, Some((_, b))) = (i != j, other) {
                let hit = touching(a, b, ducts[i].r + ducts[j].r - HOSE_SQUEEZE);
                conflicts += (!hit.is_empty()) as usize;
                contested[i].extend(hit);
            }
        }
        for (radius, b) in fixed {
            let hit = touching(a, b, ducts[i].r + radius - HOSE_SQUEEZE);
            conflicts += 2 * (!hit.is_empty()) as usize;
            contested[i].extend(hit);
        }
        let blocked = samples_blocked(scene, &ducts[i], a);
        conflicts += 4 * blocked.min(1);
    }
    (conflicts, contested)
}

struct Reader<'a>(&'a [f64]);
impl Reader<'_> {
    fn one(&mut self) -> f64 {
        let v = self.0[0];
        self.0 = &self.0[1..];
        v
    }
    fn v(&mut self) -> V {
        [self.one(), self.one(), self.one()]
    }
    fn ids(&mut self) -> Vec<u32> {
        let n = self.one() as usize;
        (0..n).map(|_| self.one() as u32).collect()
    }
}

/// Scena e regole comuni a tutte le prove di un calcolo.
struct Ctx<'a> {
    scene: &'a Scene,
    clear: &'a Congestion,
    fixed: &'a [(f64, Vec<V>)],
    widest: f64,
    reach: f64,
    descend: bool,
}

/// Variante scelta (punti che toccano, tubo con raccordi e modo, percorso) o motivo del fallimento.
type Choice = (Option<(usize, Duct, (Vec<V>, Vec<V>))>, Option<(Fail, Vec<V>)>);

/// Tutte le varianti di un tubo, dalla più semplice all'ultima risorsa: raccordi
/// più lunghi, discesa verticale, curve di 90° sul raccordo, griglie spostate.
/// Indipendente dagli altri tubi in movimento: si può calcolare su più worker.
fn ladder(ctx: &Ctx, base: &Duct, traffic: &Congestion, work: &mut Search) -> Choice {
    let mut failure = None;
    // Prima in piano con ogni raccordo, poi con la discesa verticale.
    let tries: Vec<(bool, usize)> = [false, true]
        .into_iter()
        .filter(|&d| !d || ctx.descend)
        .flat_map(|d| (0..base.leads.len()).map(move |k| (d, k)))
        .collect();
    let sharp_tries = tries.clone();
    let mut choice = None;
    // Raccordo d'arrivo dentro un ostacolo con ogni variante: griglie
    // spostate e curve strette non cambiano nulla, costano solo tempo.
    let mut walled = true;
    // Nessuna catena di celle libere sulla griglia principale: si salta alle griglie spostate.
    let open = reachable(ctx.scene, base, &base.leads, ctx.descend);
    if !open {
        walled = false;
        failure = Some((Fail::Closed, Vec::new()));
    }
    // Ricerca esaurita sulla scena libera: lo spazio è aperto ma l'arrivo non si
    // raggiunge sulla griglia principale. Restano curve strette e griglie spostate.
    let mut endless = true;
    for (attempt, &(down, k)) in tries.iter().enumerate().filter(|_| open) {
        let mut duct = base.clone();
        (duct.from, duct.to) = duct.leads[k];
        duct.descend = down;
        let raw = search(ctx.scene, &duct, traffic, work);
        let mut found = raw.as_ref().ok().and_then(|raw| smooth(ctx.scene, &duct, traffic, raw));
        let mut raw = raw;
        if found.is_none() {
            raw = search(ctx.scene, &duct, ctx.clear, work);
            found = raw.as_ref().ok().and_then(|raw| smooth(ctx.scene, &duct, ctx.clear, raw));
        }
        walled &= matches!(raw, Err(Fail::Goal));
        endless &= matches!(raw, Err(Fail::Limit));
        if found.is_some() || attempt == 0 {
            failure = found.is_none().then(|| match raw {
                Ok(raw) => (Fail::Bend, raw),
                Err(why) => (why, Vec::new()),
            });
        }
        // Anche il primo raccordo esaurisce la ricerca sulla scena libera: gli altri
        // raccordi cambiano di pochi centimetri, il giro sarebbe lo stesso.
        if endless {
            break;
        }
        // Pulito: si tiene subito. Se tocca, si provano le altre varianti
        // e vince quella che tocca meno.
        if let Some(route) = found {
            let blocked = samples_blocked(ctx.scene, &duct, &route.1);
            if choice.as_ref().map_or(true, |c: &(usize, Duct, (Vec<V>, Vec<V>))| blocked < c.0) {
                choice = Some((blocked, duct, route));
            }
            if blocked == 0 {
                break;
            }
        }
    }
    // Poi curve di 90° sul raccordo (muro subito davanti al collare).
    if open && !walled && choice.as_ref().map_or(true, |c| c.0 > 0) {
        for &(down, k) in &sharp_tries {
            let mut duct = base.clone();
            (duct.from, duct.to) = duct.leads[k];
            duct.descend = down;
            duct.sharp = true;
            let raw = search(ctx.scene, &duct, ctx.clear, work);
            // Ricerca esaurita anche qui: gli altri raccordi rifarebbero lo stesso giro.
            if endless && matches!(raw, Err(Fail::Limit)) {
                break;
            }
            let Some(route) = raw.ok().and_then(|raw| smooth(ctx.scene, &duct, ctx.clear, &raw)) else { continue };
            let blocked = samples_blocked(ctx.scene, &duct, &route.1);
            if choice.as_ref().map_or(true, |c: &(usize, Duct, (Vec<V>, Vec<V>))| blocked < c.0) {
                choice = Some((blocked, duct, route));
            }
            if blocked == 0 {
                break;
            }
        }
    }
    // Ultima risorsa, varchi più stretti di una cella (un vano di 30 cm per un Ø248
    // ovalizzato): la stessa ricerca su griglie spostate di mezza cella.
    if !walled && choice.as_ref().map_or(true, |c| c.0 > 0) {
        // Riquadro del tubo con 1,5 m di margine: la scena spostata costa poco.
        let ends = [base.start, base.end];
        let low: V = std::array::from_fn(|a| ends.iter().map(|p| p[a]).fold(f64::INFINITY, f64::min) - 1.5);
        let high: V = std::array::from_fn(|a| ends.iter().map(|p| p[a]).fold(f64::NEG_INFINITY, f64::max) + 1.5);
        // Griglia principale esaurita senza essere chiusa (il riempimento passa, ma
        // l'arrivo non si piega nel collare): poche ricerche esaurite anche qui
        // bastano. shortcut: soglia misurata (2 lascia irrisolti i progetti sp),
        // da sostituire se lo strato di fattibilità imparerà le regole d'arrivo.
        let mut exhausted = 0;
        for offset in OFFSETS.iter() {
            if endless && exhausted >= 4 {
                break;
            }
            let (s2, w2, c2) = &mut {
                let g = &ctx.scene.grid;
                let first = g.cell_of(low).map(|c| c.max(0));
                let last = g.cell_of(high);
                let grid = Grid {
                    cell: g.cell,
                    min: std::array::from_fn(|a| g.min[a] + (first[a] as f64 - offset[a]) * g.cell),
                    n: std::array::from_fn(|a| (last[a].min(g.n[a] - 1) - first[a] + 1).max(1) + (offset[a] > 0.0) as i64),
                };
                let s2 = Scene::new(grid, ctx.scene.obstacles.clone(), ctx.reach);
                let size2 = s2.grid.size();
                let mut c2 = Congestion { occupancy: vec![0; size2], history: vec![0.0; size2], pressure: ctx.clear.pressure };
                for (radius, points) in ctx.fixed {
                    stamp(&s2, &mut c2.occupancy, points, radius + ctx.widest - HOSE_SQUEEZE, 40);
                }
                let w2 = Search::new(150_000, size2);
                (s2, w2, c2)
            };
            let mut probe = base.clone();
            probe.mask = remap_mask(&ctx.scene.grid, &s2.grid, &base.mask);
            if !reachable(s2, &probe, &base.leads, ctx.descend) {
                continue;
            }
            for &(down, k) in &tries {
                let mut duct = base.clone();
                (duct.from, duct.to) = duct.leads[k];
                duct.descend = down;
                let mut local = duct.clone();
                local.mask = remap_mask(&ctx.scene.grid, &s2.grid, &duct.mask);
                let raw = search(s2, &local, c2, w2);
                if matches!(raw, Err(Fail::Limit)) {
                    exhausted += 1;
                    if endless && exhausted >= 4 {
                        break;
                    }
                }
                let Some(route) = raw.ok().and_then(|raw| smooth(s2, &local, c2, &raw)) else { continue };
                let blocked = samples_blocked(ctx.scene, &duct, &route.1);
                if choice.as_ref().map_or(true, |c: &(usize, Duct, (Vec<V>, Vec<V>))| blocked < c.0) {
                    choice = Some((blocked, duct, route));
                }
                if blocked == 0 {
                    break;
                }
            }
            if choice.as_ref().is_some_and(|c| c.0 == 0) {
                break;
            }
        }
    }
    (choice, failure)
}

pub fn route(data: &[f64]) -> Vec<f64> {
    let mut r = Reader(data);
    let grid = Grid { cell: r.one(), min: r.v(), n: [r.one() as i64, r.one() as i64, r.one() as i64] };
    let rounds = r.one() as usize;
    let descend = r.one() != 0.0;
    let mut obstacles = Vec::new();
    for _ in 0..r.one() as usize {
        let body = Body { center: r.v(), axes: [r.v(), r.v(), r.v()], half: r.v() };
        obstacles.push(Obstacle { shape: Shape::Box(body), id: r.one() as u32, ceiling: false });
    }
    for _ in 0..r.one() as usize {
        let t = [r.v(), r.v(), r.v()];
        obstacles.push(Obstacle { shape: Shape::Triangle(t), id: r.one() as u32, ceiling: r.one() != 0.0 });
    }
    let columns = (grid.n[0] * grid.n[1]) as usize;
    let mut ducts: Vec<Duct> = (0..r.one() as usize)
        .map(|_| {
            let (radius, tight, min_factor, diameter_mm) = (r.one(), r.one(), r.one(), r.one());
            let (start, end) = (r.v(), r.v());
            let leads: Vec<(V, V)> = (0..r.one() as usize).map(|_| (r.v(), r.v())).collect();
            Duct {
                r: radius,
                tight,
                min_factor,
                diameter_mm,
                start,
                from: leads[0].0,
                to: leads[0].1,
                end,
                start_ids: r.ids(),
                end_ids: r.ids(),
                end_soft: r.ids(),
                leads,
                descend: false,
                sharp: false,
                fan: r.one() != 0.0,
                mask: if r.one() != 0.0 { (0..columns).map(|_| r.one() != 0.0).collect() } else { Vec::new() },
            }
        })
        .collect();
    let fixed: Vec<(f64, Vec<V>)> = (0..r.one() as usize)
        .map(|_| {
            let radius = r.one();
            let n = r.one() as usize;
            (radius, (0..n).map(|_| r.v()).collect())
        })
        .collect();
    let widest = ducts.iter().map(|d| d.r).chain(fixed.iter().map(|f| f.0)).fold(0.05, f64::max);
    // Un punto dista dal centro della sua cella fino a mezza diagonale.
    let reach = widest + grid.cell * 0.87;
    let scene = Scene::new(grid, obstacles, reach);
    let size = scene.grid.size();
    let mut traffic = Congestion { occupancy: vec![0; size], history: vec![0.0; size], pressure: 0.5 };
    // I tubi fissi pesano come un muro: non si spostano mai.
    for (radius, points) in &fixed {
        stamp(&scene, &mut traffic.occupancy, points, radius + widest - HOSE_SQUEEZE, 40);
    }
    // Scena con i soli tubi fissi: chi fallisce nel traffico si riprova qui
    // prima di darlo per impossibile (il traffico blocca anche i raddrizzamenti).
    let clear = Congestion { occupancy: traffic.occupancy.clone(), history: vec![0.0; size], pressure: traffic.pressure };
    let mut work = Search::new(200_000, size);
    let ctx = Ctx { scene: &scene, clear: &clear, fixed: &fixed, widest, reach, descend };
    // Coda facoltativa: 1 = solo le varianti dei tubi indicati (un worker di un
    // gruppo), 2 = varianti già scelte da altri worker, poi il negoziato.
    let mode = if r.0.is_empty() { 0 } else { r.one() as i32 };
    if mode == 1 {
        let wanted: Vec<usize> = (0..r.one() as usize).map(|_| r.one() as usize).collect();
        let mut out = vec![wanted.len() as f64];
        for i in wanted {
            let (choice, why) = ladder(&ctx, &ducts[i], &clear, &mut work);
            out.push(i as f64);
            match choice {
                Some((_, duct, (path, _))) => {
                    let k = duct.leads.iter().position(|l| l.0 == duct.from && l.1 == duct.to).unwrap_or(0);
                    out.extend([1.0, k as f64, duct.descend as i32 as f64, duct.sharp as i32 as f64, path.len() as f64]);
                    path.iter().for_each(|p| out.extend(p));
                }
                None => {
                    let (why, raw) = why.unwrap_or((Fail::Closed, Vec::new()));
                    out.extend([-(why as i32 as f64), raw.len() as f64]);
                    raw.iter().for_each(|p| out.extend(p));
                }
            }
        }
        return out;
    }
    let mut preset: Vec<Option<Choice>> = ducts.iter().map(|_| None).collect();
    if mode == 2 {
        for (i, slot) in preset.iter_mut().enumerate() {
            let flag = r.one();
            if flag > 0.0 {
                let (k, down, sharp) = (r.one() as usize, r.one() != 0.0, r.one() != 0.0);
                let path: Vec<V> = (0..r.one() as usize).map(|_| r.v()).collect();
                let mut duct = ducts[i].clone();
                (duct.from, duct.to) = duct.leads[k];
                (duct.descend, duct.sharp) = (down, sharp);
                *slot = Some(match curve_samples(&duct, &path) {
                    Some(samples) => (Some((samples_blocked(&scene, &duct, &samples), duct, (path, samples))), None),
                    None => (None, Some((Fail::Bend, path))),
                });
            } else if flag < 0.0 {
                let why = match -flag as i32 { 1 => Fail::Start, 2 => Fail::Goal, 3 => Fail::Limit, 5 => Fail::Bend, _ => Fail::Closed };
                let raw: Vec<V> = (0..r.one() as usize).map(|_| r.v()).collect();
                *slot = Some((None, Some((why, raw))));
            }
        }
    }
    let mut routes: Vec<Option<(Vec<V>, Vec<V>)>> = ducts.iter().map(|_| None).collect();
    let mut hopeless = vec![false; ducts.len()];
    let mut failure: Vec<Option<(Fail, Vec<V>)>> = ducts.iter().map(|_| None).collect();
    let mut best: (usize, Vec<Option<(Vec<V>, Vec<V>)>>) = (usize::MAX, Vec::new());
    let mut used_rounds = 0;
    let mut stale = 0;
    for round in 0..rounds {
        used_rounds = round + 1;
        for i in 0..ducts.len() {
            if hopeless[i] {
                continue;
            }
            // Raccordi più lunghi: chi non si piega col primo riprova col dritto più lungo.
            if routes[i].is_none() && round == 0 {
                let (choice, why) = match preset[i].take() {
                    // Variante scelta da un altro worker sulla scena vuota: rifatta qui col
                    // traffico dei tubi già posati, altrimenti il negoziato parte peggio.
                    Some((Some((blocked, duct, route)), why)) => {
                        let again = search(&scene, &duct, &traffic, &mut work).ok().and_then(|raw| smooth(&scene, &duct, &traffic, &raw));
                        match again {
                            Some(again) if samples_blocked(&scene, &duct, &again.1) <= blocked => (Some((blocked, duct, again)), why),
                            _ => (Some((blocked, duct, route)), why),
                        }
                    }
                    Some(given) => given,
                    None => ladder(&ctx, &ducts[i], &traffic, &mut work),
                };
                failure[i] = why;
                if let Some((_, duct, route)) = choice {
                    failure[i] = None;
                    ducts[i] = duct;
                    routes[i] = Some(route);
                }
                if routes[i].is_none() {
                    hopeless[i] = true;
                    continue;
                }
                let duct = &ducts[i];
                let samples = &routes[i].as_ref().unwrap().1;
                stamp(&scene, &mut traffic.occupancy, samples, duct.r + widest - HOSE_SQUEEZE, 1);
                continue;
            }
            let duct = &ducts[i];
            if let Some((_, samples)) = &routes[i] {
                stamp(&scene, &mut traffic.occupancy, samples, duct.r + widest - HOSE_SQUEEZE, -1);
            }
            let raw = search(&scene, duct, &traffic, &mut work);
            let found = raw.ok().and_then(|raw| smooth(&scene, duct, &traffic, &raw));
            if found.is_some() {
                routes[i] = found;
            }
            if let Some((_, samples)) = &routes[i] {
                stamp(&scene, &mut traffic.occupancy, samples, duct.r + widest - HOSE_SQUEEZE, 1);
            }
        }
        let (conflicts, contested) = judge(&scene, &ducts, &fixed, &routes);
        for (i, points) in contested.into_iter().enumerate() {
            let reach = ducts[i].r;
            for p in points {
                scene.grid.each(sub(p, [reach; 3]), add(p, [reach; 3]), |k, _| traffic.history[k] += 0.08);
            }
        }
        stale += 1;
        if conflicts < best.0 {
            best = (conflicts, routes.clone());
            stale = 0;
        }
        // Conflitti fermi da diversi giri: insistere costa secondi e non li scioglie.
        if conflicts == 0 || stale >= 7 {
            break;
        }
        traffic.pressure *= 1.6;
    }
    // Rifinitura: chi è ancora in conflitto si rifà con gli altri tubi come muri.
    let (mut conflicts, mut routes) = best;
    for _ in 0..3 {
        if conflicts == 0 {
            break;
        }
        let mut improved = false;
        let (_, contested) = judge(&scene, &ducts, &fixed, &routes);
        let troubled = |i: usize| routes[i].as_ref().is_some_and(|r| !contested[i].is_empty() || samples_blocked(&scene, &ducts[i], &r.1) > 0);
        let todo: Vec<usize> = (0..ducts.len()).filter(|&i| !hopeless[i] && troubled(i)).collect();
        for i in todo {
            let mut walls = Congestion { occupancy: clear.occupancy.clone(), history: vec![0.0; size], pressure: 1000.0 };
            for (j, other) in routes.iter().enumerate() {
                if let (true, Some((_, samples))) = (i != j, other) {
                    stamp(&scene, &mut walls.occupancy, samples, ducts[i].r + ducts[j].r - HOSE_SQUEEZE, 1);
                }
            }
            // Ogni variante (raccordi, discesa, curve strette): vince la prima che riduce i conflitti.
            let leads = ducts[i].leads.len();
            let mut variants = Vec::new();
            for sharp in [false, true] {
                for down in [false, true].into_iter().filter(|&d| !d || descend) {
                    variants.extend((0..leads).map(|k| (sharp, down, k)));
                }
            }
            for (sharp, down, k) in variants {
                let mut duct = ducts[i].clone();
                (duct.from, duct.to) = duct.leads[k];
                duct.descend = down;
                duct.sharp = sharp;
                let Some(found) = search(&scene, &duct, &walls, &mut work).ok().and_then(|raw| smooth(&scene, &duct, &walls, &raw)) else {
                    continue;
                };
                if samples_blocked(&scene, &duct, &found.1) > 0 {
                    continue;
                }
                let old = routes[i].replace(found);
                let (after, _) = judge(&scene, &ducts, &fixed, &routes);
                if after < conflicts {
                    conflicts = after;
                    improved = true;
                    ducts[i] = duct;
                    break;
                }
                routes[i] = old;
            }
        }
        if !improved {
            break;
        }
    }
    let mut out = vec![used_rounds as f64, conflicts as f64];
    for (i, path) in routes.into_iter().map(|r| r.map(|r| r.0)).enumerate() {
        match path {
            Some(points) => {
                out.push(points.len() as f64);
                for p in points {
                    out.extend(p);
                }
            }
            // Fallito: -motivo, poi la strada grezza (se c'è) per la diagnosi.
            None => {
                let (why, raw) = failure[i].clone().unwrap_or((Fail::Closed, Vec::new()));
                out.push(-(why as i32 as f64));
                out.push(raw.len() as f64);
                for p in raw {
                    out.extend(p);
                }
            }
        }
    }
    out
}

/// Ingresso nel buffer (vedi `rust/negotiate.ts`), uscita: [giri, conflitti,
/// poi per ogni tubo: n, n terne x, y, quota].
#[no_mangle]
pub extern "C" fn negotiate_routes() -> *const f64 {
    crate::BUFFER.with(|b| {
        let out = route(&b.borrow());
        let mut b = b.borrow_mut();
        *b = out;
        b.as_ptr()
    })
}


