export function formatGibsDate(date: Date) {
  return date.toISOString().slice(0, 10);
}

export function daysAgo(days: number) {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() - days);
  return formatGibsDate(date);
}

export function timelineOptions() {
  return Array.from({ length: 8 }, (_, index) => ({
    label: index === 0 ? 'Today' : `${index}d ago`,
    value: daysAgo(index)
  }));
}
