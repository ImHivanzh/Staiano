//! Porting di src/domain/ducted/flexible-curve.ts (stesse formule, stesso ordine).
//! Scambio con JS tramite un buffer di f64, senza wasm-bindgen.
mod flexible_curve;
mod floor;
mod layered;
mod math;
mod negotiate;

use std::cell::RefCell;

thread_local!(pub(crate) static BUFFER: RefCell<Vec<f64>> = const { RefCell::new(Vec::new()) });

/// Riserva il buffer di ingresso/uscita e ne restituisce l'indirizzo.
#[no_mangle]
pub extern "C" fn reserve(len: usize) -> *mut f64 {
    BUFFER.with(|b| {
        let mut b = b.borrow_mut();
        b.clear();
        b.resize(len, 0.0);
        b.as_mut_ptr()
    })
}

/// Ingresso: `points` terne [x, quota, y] nel buffer. Uscita: indirizzo di
/// [raggio minimo, numero di tratti, tratti...], oppure nullo se non realizzabile.
/// Tratto retto: [0, a, b]. Raccordo: [1, centro, radiale, tangente, angolo].
#[no_mangle]
pub extern "C" fn flexible_duct_curve(
    points: usize,
    diameter_mm: f64,
    minimum_factor: f64,
    outer_radius_m: f64,
) -> *const f64 {
    BUFFER.with(|b| {
        let mut b = b.borrow_mut();
        let input: Vec<[f64; 3]> = b[..points * 3]
            .chunks_exact(3)
            .map(|c| [c[0], c[1], c[2]])
            .collect();
        match flexible_curve::curve(&input, diameter_mm, minimum_factor, outer_radius_m) {
            Some(out) => {
                *b = out;
                b.as_ptr()
            }
            None => std::ptr::null(),
        }
    })
}

/// Lunghezza dell'ultimo risultato nel buffer: serve a copiarlo per un altro worker.
#[no_mangle]
pub extern "C" fn buffer_len() -> usize {
    BUFFER.with(|b| b.borrow().len())
}
