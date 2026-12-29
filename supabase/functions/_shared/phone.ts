/** Whether the things an AI names in a camera picture include a phone. Headphones, earphones and microphones are not one. */
export const isPhone = (things: string[] = []) =>
  things.some((thing) => /\b(smart|cell|mobile)?[ -]?phones?\b|\bmobiles?\b/i.test(thing.replace(/(head|ear|micro)[ -]?phones?/gi, '')));
