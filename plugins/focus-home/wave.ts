// Буквы соединены, поэтому меняем высоту узлов одного контура.
// В месте переплетения плавно смешиваем смещение двух букв.
const beats = [
  [0, 0, 0], [.052, 0, 0], [.082, -9, 0], [.146, 60, -6],
  [.184, 35, 28], [.216, -7, 56], [.253, 5, 35], [.286, 0, -7],
  [.323, 0, 4], [.36, 0, 0], [1, 0, 0],
];
const times = beats.map(([t]) => t).join(";");
const easing = [
  "0 0 1 1", ".45 0 .7 1", ".2 .68 .35 1", ".45 0 .62 .65",
  ".3 .5 .44 1", ".42 0 .68 .62", ".35 .58 .58 1",
  ".32 0 .48 1", ".42 0 .58 1", "0 0 1 1",
].join(";");

function wave(path: string) {
  // Контуры знака и бликов заданы абсолютными командами M, C, L и Z.
  const values = beats.map(([, left, right]) => {
    if (!left && !right) return path;
    // В SVG знак минуса может разделять координаты вместо пробела.
    return path.replace(/(-?\d+(?:\.\d+)?)\s*(-?\d+(?:\.\d+)?)/g, (_, x, y) => {
      const t = Math.max(0, Math.min(1, (Number(x) + Number(y) * .24 - 190) / 126));
      const blend = t * t * (3 - 2 * t);
      const rise = left + (right - left) * blend;
      const lift = rise * (1.08 - +y / 1600);
      return x + " " + (+y - lift).toFixed(2);
    });
  }).join(";");
  return `<animate attributeName="d" dur="5s" repeatCount="indefinite" calcMode="spline"
    keyTimes="${times}" keySplines="${easing}" values="${values}"/>`;
}

function shine(x: number, start: number) {
  const path = `M${x+103} 37 L${x+47} 248 C${x+26} 326 ${x+73} 366 ${x+143} 349 C${x+203} 334 ${x+254} 278 ${x+254} 220 C${x+254} 164 ${x+199} 123 ${x+127} 154 C${x+98} 167 ${x+76} 186 ${x+55} 211`;
  return `<path d="${path}" fill="none" pathLength="100" stroke="white" stroke-width="56"
      stroke-linecap="round" stroke-dasharray="14 130" stroke-dashoffset="22">
    ${wave(path)}
    <animate attributeName="stroke-dashoffset" dur="5s" repeatCount="indefinite"
      keyTimes="0;${start};${start+.154};1" values="22;22;-109;-109"/>
  </path>`;
}

export function logoWithWave(logo: string) {
  const source = atob(logo.split(",")[1]);
  const animated = source.replace('viewBox="-8 -8 507 405"', 'viewBox="-8 -80 507 495"')
    .replace(/<path([^>]*?) d="([^"]+)"([^>]*?)\/>/g, (original, prefix, path, suffix) => {
      if (/[HV]/.test(path)) return original;
      return `<path${prefix} d="${path}"${suffix}>${wave(path)}</path>`;
    })
    .replace("</svg>", `<defs>
      <filter id="shine" x="-55%" y="-50%" width="210%" height="200%" color-interpolation-filters="sRGB">
        <feGaussianBlur stdDeviation="20"/>
      </filter>
    </defs>
    <g clip-path="url(#mark-clip)" opacity=".84">
      <g filter="url(#shine)">${shine(0, .065)}${shine(205, .146)}</g>
    </g></svg>`);
  return "data:image/svg+xml;base64," + btoa(animated);
}
