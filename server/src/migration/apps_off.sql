-- The console apps an administrator switched off for the whole deployment (docs/web.md, 「Screens a unit brings」), with
-- what each was named by, so one whose service does not answer is still listed. An app that is on has no row.
CREATE TABLE public.web_apps_off (
    service text PRIMARY KEY,
    screen text NOT NULL,
    role text NOT NULL,
    titles text NOT NULL,
    icon text NOT NULL,
    off_at bigint NOT NULL
);
