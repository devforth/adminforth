// Number('') is 0, so an emptied field would store a real zero
export function numberInputValue(raw: string | undefined | null): number | null {
  if (raw == null || raw.trim() === '') {
    return null;
  }
  const value = Number(raw);
  return Number.isNaN(value) ? null : value;
}

// a JS number would round an id past 2^53, so such an id stays as it came
export function relatedIdValue(id: any): any {
  return Math.abs(+id) > Number.MAX_SAFE_INTEGER ? id : +id;
}
