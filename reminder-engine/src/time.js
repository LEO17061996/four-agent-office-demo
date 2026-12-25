// Local clock times in a named time zone, using only what Node ships with.

function parts(ms, timeZone) {
  const f = new Intl.DateTimeFormat('en-GB', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
  return Object.fromEntries(f.formatToParts(ms).map((p) => [p.type, p.value]));
}

/** "2026-12-28" for the given moment, as seen in timeZone. */
export function localDay(ms, timeZone) {
  const p = parts(ms, timeZone);
  return `${p.year}-${p.month}-${p.day}`;
}

/** "09:05" for the given moment, as seen in timeZone. */
export function localTime(ms, timeZone) {
  const p = parts(ms, timeZone);
  return `${p.hour}:${p.minute}`;
}

/** The moment when it is `day` ("2026-12-28") at `time` ("18:00") in timeZone. */
export function toInstant(day, time, timeZone) {
  const wanted = Date.parse(`${day}T${time}:00Z`);
  if (Number.isNaN(wanted)) throw new Error(`Not a day and time: ${day} ${time}`);
  let guess = wanted;
  // Twice, because the offset can change between the first guess and the answer.
  for (let i = 0; i < 2; i++) {
    const p = parts(guess, timeZone);
    const seen = Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}Z`);
    guess += wanted - seen;
  }
  return guess;
}

export function addDays(day, n) {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
