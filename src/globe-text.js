// The globe in words, for visitors who can't see the canvas: who is on it,
// where they are, the route their cards take and the line they are quoted on.
// Built from the same roster the globe draws, so the two can never disagree
// and a new spreadsheet needs no edit here.
//
// Bios stay in the panel: read one after another they give away what the
// month's mystery figure has in common.

export function initGlobeText(container, participants) {
  if (!container) return; // a cached index.html may predate the slot
  const list = document.createElement("ul");
  for (const p of participants) {
    const item = document.createElement("li");
    item.textContent = describe(p);
    list.append(item);
  }
  container.append(list);
}

function describe(p) {
  const place = p.city.includes(p.country) ? p.city : `${p.city}, ${p.country}`;
  const parts = [`${p.name}, ${place}.`];
  if (p.journey.length) {
    const stops = [p.journey[0].from, ...p.journey.map((leg) => leg.to)];
    parts.push(`Cards travel from ${stops.join(" to ")}.`);
  }
  if (p.pullQuote) parts.push(`“${p.pullQuote}”`);
  return parts.join(" ");
}
