// Overhead district beneath the live routes and pickup markers.
window.ModelTown = (() => {
  function house(x, y, roof, stop) {
    return `<g transform="translate(${x} ${y})"${stop ? ` data-town-stop="${stop}"` : ''}>
      <rect x="-24" y="-17" width="48" height="34" rx="4" fill="#fff2d6" stroke="#8a9376"/>
      <rect x="-22" y="-15" width="44" height="27" rx="2" fill="${roof}"/>
      <path d="M0 -15h20v27H0z" fill="#38493a" opacity=".13"/>
      <path d="M-19 14h9m6 0h8m6 0h9" stroke="#758b81" stroke-width="2"/>
    </g>`;
  }

  function shop(x, y) {
    return `<g transform="translate(${x} ${y})" data-town-shop="">
      <path d="M0 20v33" stroke="#f2ead0" stroke-width="12"/>
      <rect x="-34" y="-21" width="68" height="46" rx="5" fill="#fff2d6" stroke="#8a9376"/>
      <rect x="-32" y="-19" width="64" height="32" rx="3" fill="#d77560"/>
      <path d="M0 -19h29v32H0z" fill="#834b44" opacity=".23"/>
      <rect x="-29" y="15" width="58" height="11" rx="2" fill="#fff0c8"/>
      <path d="M-25 16v9m12-9v9m13-9v9m13-9v9m12-9v9" stroke="#d77560" stroke-width="6"/>
    </g>`;
  }

  function layout(coords, roads) {
    const [market, first, second, third] = coords;
    const streets = roads.map(([start, end]) => {
      const points = [coords[start], coords[end]].map(point => point.join(',')).join(' ');
      return `<polyline points="${points}"/>`;
    }).join('');
    const trees = [[61,129],[69,152],[73,214],[268,210],[286,196],[346,246],[388,337],[598,226],[580,244]];
    return `<rect width="660" height="388" fill="#bbdbd9"/>
      <path d="M24 96L87 29 542 25 635 91V303L578 359H107L24 305Z" fill="#dce4c1" stroke="#a6bea6" stroke-width="2"/>
      <g fill="none" stroke-linecap="round">
        <g stroke="#b6b18f" stroke-width="22">${streets}</g>
        <g stroke="#fff0d3" stroke-width="17">${streets}</g>
      </g>
      <g fill="#89ac82" stroke="#6e9a79" stroke-width="2">
        ${trees.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="10"/>`).join('')}
      </g>
      ${house(241, 69, '#b8bc94')}
      ${house(295, 74, '#b4bdac')}
      ${house(82, 264, '#bfac8a')}
      ${house(299, 318, '#b4bdac')}
      ${house(547, 301, '#bfac8a')}
      ${shop(market[0] - 5, market[1] - 56)}
      ${house(first[0] + 28, first[1] - 54, '#6daba3', 1)}
      ${house(second[0] + 63, second[1] - 37, '#df9b55', 2)}
      ${house(third[0] + 17, third[1] - 52, '#a78bab', 3)}`;
  }

  return { layout };
})();
