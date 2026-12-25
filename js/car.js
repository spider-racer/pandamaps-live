// Marcadores personalizados do PandaMaps: carro (BYD Atto 2 Malachite, vista de cima)
// e pino de destino. Tudo em SVG inline, sem imagens externas.

export function createCarMarker() {
  const el = document.createElement('div');
  el.className = 'car-marker';
  el.setAttribute('role', 'img');
  el.setAttribute('aria-label', 'Carro do motorista: BYD Atto 2 Malachite');
  el.innerHTML = `
    <div class="car-rotor">
      <svg class="car-arrow" viewBox="0 0 30 18" width="27" height="16" aria-hidden="true">
        <path d="M5 13.2 15 4.6l10 8.6" fill="none" stroke="#8BF8FF" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M9.4 15.2 15 10.4l5.6 4.8" fill="none" stroke="#57E9F7" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" opacity=".55"/>
      </svg>
      <svg class="car-svg" viewBox="0 0 64 108" aria-hidden="true">
        <defs>
          <linearGradient id="pmc-body" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stop-color="#4AF0E4"/>
            <stop offset=".16" stop-color="#23D2C8"/>
            <stop offset=".42" stop-color="#12ADA7"/>
            <stop offset=".66" stop-color="#0FA3A0"/>
            <stop offset=".86" stop-color="#0A8580"/>
            <stop offset="1" stop-color="#075E5C"/>
          </linearGradient>
          <linearGradient id="pmc-gloss" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stop-color="#FFFFFF" stop-opacity=".34"/>
            <stop offset=".16" stop-color="#FFFFFF" stop-opacity=".04"/>
            <stop offset=".55" stop-color="#000000" stop-opacity="0"/>
            <stop offset="1" stop-color="#001416" stop-opacity=".42"/>
          </linearGradient>
          <linearGradient id="pmc-glass" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stop-color="#1B3B44"/>
            <stop offset=".55" stop-color="#0E2329"/>
            <stop offset="1" stop-color="#081418"/>
          </linearGradient>
        </defs>

        <!-- rodas -->
        <rect x="1.8" y="19.5" width="7.4" height="17.5" rx="3.2" fill="#080D11" stroke="#020507" stroke-width=".8"/>
        <rect x="54.8" y="19.5" width="7.4" height="17.5" rx="3.2" fill="#080D11" stroke="#020507" stroke-width=".8"/>
        <rect x="1.8" y="68" width="7.4" height="18.5" rx="3.2" fill="#080D11" stroke="#020507" stroke-width=".8"/>
        <rect x="54.8" y="68" width="7.4" height="18.5" rx="3.2" fill="#080D11" stroke="#020507" stroke-width=".8"/>

        <!-- carroceria SUV compacto (frente para cima) -->
        <path d="M32 5.2C40.6 5.2 49.4 8.1 52.8 14.4C55.9 20.2 57 29 57 39L57 69C57 81.5 55.3 90.6 50.6 95.8C46.9 99.8 40.2 102.2 32 102.2C23.8 102.2 17.1 99.8 13.4 95.8C8.7 90.6 7 81.5 7 69L7 39C7 29 8.1 20.2 11.2 14.4C14.6 8.1 23.4 5.2 32 5.2Z" fill="url(#pmc-body)"/>
        <path d="M32 5.2C40.6 5.2 49.4 8.1 52.8 14.4C55.9 20.2 57 29 57 39L57 69C57 81.5 55.3 90.6 50.6 95.8C46.9 99.8 40.2 102.2 32 102.2C23.8 102.2 17.1 99.8 13.4 95.8C8.7 90.6 7 81.5 7 69L7 39C7 29 8.1 20.2 11.2 14.4C14.6 8.1 23.4 5.2 32 5.2Z" fill="url(#pmc-gloss)" stroke="#032A2B" stroke-width="1.5"/>

        <!-- capô: vincos e friso central -->
        <path d="M18.6 14.6C19.2 21 18.4 27.4 17.2 32.2" fill="none" stroke="#063F3E" stroke-width="1.1" stroke-linecap="round" opacity=".55"/>
        <path d="M45.4 14.6C44.8 21 45.6 27.4 46.8 32.2" fill="none" stroke="#063F3E" stroke-width="1.1" stroke-linecap="round" opacity=".55"/>
        <path d="M32 9.6V31" fill="none" stroke="#FFFFFF" stroke-width="1" opacity=".16"/>

        <!-- grade e faróis de LED -->
        <path d="M22.4 9.8Q32 7.6 41.6 9.8L40.8 12.4Q32 10.6 23.2 12.4Z" fill="#052023" opacity=".92"/>
        <path d="M12.8 16.8Q17.2 12.9 23.8 11.8L24.7 15.7Q18.8 16.7 14.6 19.8Z" fill="#F0FEFF" stroke="#9BF8FF" stroke-width=".6"/>
        <path d="M51.2 16.8Q46.8 12.9 40.2 11.8L39.3 15.7Q45.2 16.7 49.4 19.8Z" fill="#F0FEFF" stroke="#9BF8FF" stroke-width=".6"/>

        <!-- para-brisa -->
        <path d="M14.9 34.2Q32 30.4 49.1 34.2L52 46Q32 42.6 12 46Z" fill="url(#pmc-glass)" stroke="#04272A" stroke-width=".9"/>
        <path d="M16.2 35.8Q23.4 33.9 30 33.8L25.4 42.4Q20.4 42.4 14.6 43.4Z" fill="#CFFAFF" opacity=".10"/>

        <!-- teto panorâmico e trilhos -->
        <rect x="12.5" y="45.4" width="39" height="28.6" rx="7.2" fill="#0A2428" stroke="#032A2B" stroke-width="1"/>
        <rect x="16" y="48.2" width="32" height="22.6" rx="5.2" fill="url(#pmc-glass)"/>
        <path d="M18.4 50.4Q22.6 49 27 49.2L23.2 67Q20.4 66.8 17.8 65.6Z" fill="#CFFAFF" opacity=".08"/>
        <rect x="13" y="48.4" width="2.2" height="22.4" rx="1.1" fill="#C4F7F2" opacity=".5"/>
        <rect x="48.8" y="48.4" width="2.2" height="22.4" rx="1.1" fill="#C4F7F2" opacity=".5"/>

        <!-- retrovisores -->
        <rect x="2.2" y="35" width="5" height="7.8" rx="2.4" fill="#0E9A93" stroke="#053B3A" stroke-width=".8"/>
        <rect x="56.8" y="35" width="5" height="7.8" rx="2.4" fill="#0E9A93" stroke="#053B3A" stroke-width=".8"/>

        <!-- vidro traseiro, antena e aerofólio -->
        <path d="M14.5 74Q32 77.4 49.5 74L51.4 82.2Q32 85.6 12.6 82.2Z" fill="url(#pmc-glass)" stroke="#04272A" stroke-width=".9"/>
        <path d="M36.5 76.2Q42 76 46.5 75.2L45.6 79.4Q41 79.9 35.4 80.1Z" fill="#CFFAFF" opacity=".07"/>
        <path d="M31.1 82.6h1.8l.5 3.2h-2.8Z" fill="#0A2428"/>
        <path d="M13.4 95.6Q32 99.4 50.6 95.6" fill="none" stroke="#04292B" stroke-width="1.6" stroke-linecap="round" opacity=".8"/>

        <!-- lanterna traseira em barra e difusor -->
        <rect x="12.4" y="90" width="10.6" height="3.6" rx="1.8" fill="#FF3D55"/>
        <rect x="41" y="90" width="10.6" height="3.6" rx="1.8" fill="#FF3D55"/>
        <path d="M23.6 91.8Q32 92.9 40.4 91.8" fill="none" stroke="#FF3D55" stroke-width="1.6" stroke-linecap="round" opacity=".8"/>
        <path d="M21.4 98.8Q32 101.2 42.6 98.8" fill="none" stroke="#042023" stroke-width="2.2" stroke-linecap="round" opacity=".8"/>
      </svg>
    </div>`;
  return el;
}

export function createDestinationMarker(label) {
  const el = document.createElement('div');
  el.className = 'dest-marker';
  el.setAttribute('role', 'img');
  el.setAttribute('aria-label', label ? `Destino: ${label}` : 'Destino');
  el.innerHTML = `
    <svg viewBox="0 0 48 60" width="42" height="53" aria-hidden="true">
      <defs>
        <linearGradient id="pmd-pin" x1="0" y1="0" x2=".35" y2="1">
          <stop offset="0" stop-color="#5FE9FF"/>
          <stop offset=".5" stop-color="#23B6F5"/>
          <stop offset="1" stop-color="#1E7BF0"/>
        </linearGradient>
      </defs>
      <path d="M24 3.2C13.9 3.2 6 10.9 6 21c0 12.6 15.6 31.4 17.1 33.3a1.15 1.15 0 0 0 1.8 0C26.4 52.4 42 33.6 42 21 42 10.9 34.1 3.2 24 3.2Z" fill="url(#pmd-pin)" stroke="#051A26" stroke-width="2.6"/>
      <circle cx="24" cy="20.8" r="8.4" fill="#04161F"/>
      <path d="M21 25.8V16.6M21 17h7.8l-1.8 3 1.8 3H21" fill="none" stroke="#EAFDFF" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`;
  return el;
}
