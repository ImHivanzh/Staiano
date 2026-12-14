const shapes = {
  // Plenum: cassa con attacco tondo sopra e canale rettangolare di fianco.
  plenum: (
    <>
      <rect x="4" y="9" width="14" height="10" rx="1.5" />
      <circle cx="9.5" cy="9" r="2.6" />
      <path d="M18 12h5v4h-5" />
    </>
  ),
  // Pilastro: colonna con base e sommità.
  pillar: (
    <>
      <rect x="7" y="3" width="10" height="18" rx="1" />
      <path d="M5 21h14M7 7h10m-10 10h10" />
    </>
  ),
  // Trave: corpo orizzontale appoggiato su due sostegni.
  beam: (
    <>
      <rect x="3" y="9" width="18" height="6" rx="1" />
      <path d="M3 6v12m18-12v12" />
    </>
  ),
  // Finto pilastro: due lastre con l'intercapedine in mezzo.
  drywall: (
    <>
      <rect x="5" y="3" width="4" height="18" rx="1" />
      <rect x="15" y="3" width="4" height="18" rx="1" />
      <path d="M12 7v10" />
    </>
  ),
  // Macchina canalizzata: corpo con i due canali in linea e ventola.
  machine: (
    <>
      <rect x="1.5" y="9.5" width="4.5" height="5" rx="0.8" />
      <rect x="18" y="9.5" width="4.5" height="5" rx="0.8" />
      <rect x="6" y="7" width="12" height="10" rx="1.5" />
      <circle cx="12" cy="12" r="2.2" />
    </>
  ),
  // Radiatore a elementi con piedini.
  radiator: (
    <>
      <rect x="3" y="5" width="18" height="11" rx="2" />
      <path d="M8 5v11m4-11v11m4-11v11M6.5 16v3m11-3v3" />
    </>
  ),
  // Ventilconvettore a cassetta: pannello quadro con ventola e aria sui 4 lati.
  fanCoil: (
    <>
      <rect x="5.5" y="5.5" width="13" height="13" rx="2" />
      <circle cx="12" cy="12" r="3.6" />
      <path d="M12 8.4V12l2.6 1.5" />
      <path d="M2 2l2.6 2.6M22 2l-2.6 2.6M2 22l2.6-2.6M22 22l-2.6-2.6" />
    </>
  ),
  // Split a parete: unità bassa con flusso d'aria verso il basso.
  split: (
    <>
      <rect x="2" y="3.5" width="20" height="8" rx="2" />
      <path d="M5 11.5h14M7 15c0 2 1.5 2 1.5 4M12 15c0 2 1.5 2 1.5 4m2.5-4c0 2 1.5 2 1.5 4" />
    </>
  ),
  // VRV/VRF: unità esterna larga con due ventole.
  vrv: (
    <>
      <rect x="1.5" y="5.5" width="21" height="13" rx="2" />
      <circle cx="8" cy="12" r="3.4" />
      <circle cx="16" cy="12" r="3.4" />
      <path d="M6 18.5v2.5m12-2.5v2.5" />
    </>
  ),
  // Pompa di calore: unità esterna verticale con ventola e calore.
  heatPump: (
    <>
      <rect x="2" y="3" width="13" height="18" rx="2" />
      <circle cx="8.5" cy="12" r="4.2" />
      <path d="M8.5 7.8V12l3 1.8" />
      <path d="M18 8c2.2 1.3 2.2 2.7 0 4s-2.2 2.7 0 4" />
      <path d="M5.5 21v1.5m6-1.5v1.5" />
    </>
  ),
  // Comando a parete: display rettangolare appeso alla linea del muro.
  wallControl: (
    <>
      <path d="M2 5h20" />
      <rect x="6" y="5" width="12" height="9" rx="1.5" />
      <path d="M9.5 9.5h5" />
    </>
  ),
  // Bocchetta/griglia di mandata con lamelle verticali.
  terminal: (
    <>
      <rect x="3" y="7" width="18" height="10" rx="1.5" />
      <path d="M7.5 10v4m3-4v4m3-4v4m3-4v4" />
    </>
  ),
};

export function EquipmentIcon({ type }: { type: keyof typeof shapes }) {
  return (
    <svg
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      style={{ fill: "none", stroke: "currentColor", strokeWidth: 2 }}
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {shapes[type]}
    </svg>
  );
}
