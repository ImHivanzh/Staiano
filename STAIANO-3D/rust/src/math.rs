/// Stesso algoritmo di Math.hypot in V8 (scala sul massimo, somma compensata):
/// con `f64::hypot` i pareggi dell'A* potrebbero risolversi diversamente.
pub fn hypot<const N: usize>(values: [f64; N]) -> f64 {
    let mut max = 0.0f64;
    for v in values {
        max = max.max(v.abs());
    }
    if max == 0.0 || max.is_infinite() {
        return max;
    }
    let (mut sum, mut compensation) = (0.0, 0.0);
    for v in values {
        let n = v.abs() / max;
        let summand = n * n - compensation;
        let preliminary = sum + summand;
        compensation = (preliminary - sum) - summand;
        sum = preliminary;
    }
    sum.sqrt() * max
}
