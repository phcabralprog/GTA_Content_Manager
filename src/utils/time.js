function sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }
function chunk(items, size) {
  const out = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
function windowsBetween(start, end, windowMinutes) {
  const result = [];
  let cursor = new Date(start);
  const finish = new Date(end);
  while (cursor < finish) {
    const next = new Date(Math.min(cursor.getTime() + windowMinutes * 60000, finish.getTime()));
    result.push({ start: new Date(cursor), end: next });
    cursor = next;
  }
  return result;
}
module.exports = { sleep, chunk, windowsBetween };
