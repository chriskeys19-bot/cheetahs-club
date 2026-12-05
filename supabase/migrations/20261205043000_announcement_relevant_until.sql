-- Optional last day an announcement stays on the current board.
--
-- Null means the app decides: a pin stays up, a date in the title stays up
-- while that day is still ahead (about three weeks), and other notes stay up
-- for two weeks. A date here is inclusive and is a Pacific calendar day.
-- The client omits this column when PostgREST says it is missing, so the
-- board still loads before this migration is applied.
--
-- Existing select / insert / update / delete policies cover the new column.
-- No new index: the board is small and the current/history split also reads
-- dates out of the note text, which this column does not replace.

alter table public.announcements
  add column if not exists relevant_until date;

comment on column public.announcements.relevant_until is
  'Last America/Los_Angeles calendar day this note stays on the current board, inclusive. Null means the pin, the dates in the note, and its age decide.';
