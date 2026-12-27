export function queueImageBatch<T>(
  previous: Promise<void>,
  uploads: Promise<T | undefined>[],
  add: (images: Awaited<T>[]) => void,
) {
  const batch = Promise.all(uploads);
  return previous.then(async () => {
    add((await batch).filter((image): image is Awaited<T> => image !== undefined));
  });
}
