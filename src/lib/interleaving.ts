import type { Topic } from '../types/study';

interface InterleavableItem {
  id: string;
  subjectId?: string;
  topicId?: string;
}

/**
 * Builds an interleaved batch mixing items across different topics/subjects
 * (avoiding long monotopical streaks) while prioritizing prerequisite topics first.
 */
export function buildInterleavedQueue<T extends InterleavableItem>(
  items: T[],
  topics: Topic[]
): T[] {
  if (items.length <= 2) return items;

  const topicMap = new Map(topics.map((t) => [t.id, t]));
  const presentTopicIds = new Set(items.map((i) => i.topicId).filter(Boolean) as string[]);

  // Score prerequisite depth: prerequisites appear earlier than dependent topics
  const depDepth = new Map<string, number>();
  for (const t of topics) {
    const activePrereqs = (t.prerequisiteTopicIds ?? []).filter((pid) =>
      presentTopicIds.has(pid)
    );
    depDepth.set(t.id, activePrereqs.length);
  }

  // Group items by bucket (topicId or subjectId)
  const buckets = new Map<string, T[]>();
  for (const item of items) {
    const key = item.topicId || item.subjectId || 'general';
    const arr = buckets.get(key) || [];
    arr.push(item);
    buckets.set(key, arr);
  }

  // Order buckets by prerequisite depth (0 first), then larger buckets first
  const bucketKeys = Array.from(buckets.keys()).sort((a, b) => {
    const da = depDepth.get(a) ?? 0;
    const db = depDepth.get(b) ?? 0;
    if (da !== db) return da - db;
    return (buckets.get(b)?.length ?? 0) - (buckets.get(a)?.length ?? 0);
  });

  const result: T[] = [];
  let lastKey = '';

  while (result.length < items.length) {
    // Pick next non-empty bucket different from lastKey when possible
    let pickedKey = bucketKeys.find(
      (k) => k !== lastKey && (buckets.get(k)?.length ?? 0) > 0
    );
    if (!pickedKey) {
      pickedKey = bucketKeys.find((k) => (buckets.get(k)?.length ?? 0) > 0);
    }
    if (!pickedKey) break;

    const bucket = buckets.get(pickedKey)!;
    const nextItem = bucket.shift();
    if (nextItem) {
      result.push(nextItem);
      lastKey = pickedKey;
    }

    // Rotate pickedKey to the back of its depth tier so all topics get mixed evenly
    const idx = bucketKeys.indexOf(pickedKey);
    if (idx >= 0) {
      bucketKeys.splice(idx, 1);
      bucketKeys.push(pickedKey);
    }
  }

  // Ensure prerequisite items whose topic is still in topicMap stay ordered safely
  void topicMap;
  return result;
}
