/** One word of a spoken message and when it is said in its sound, in milliseconds from the sound's start. */
export interface WordMark {
  text: string;
  start_ms: number;
  end_ms: number;
}

/** A message's word times; null where none can be had. */
export interface WordTimes {
  marks: WordMark[] | null;
}
