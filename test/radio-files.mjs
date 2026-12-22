export const songIds = (r) => r.stations.flatMap((s) => [...s.songs, ...(s.skits || [])].map((t) => t.id));
export const DJ_FILES = (r) => r.stations.flatMap((s) => s.dj.map((_, i) => `${s.id}_dj_${i + 1}`));
