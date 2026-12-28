-- Whether a device asked to be rung for a voice briefing that finished (docs/web.md, 「Notifications」).
ALTER TABLE public.web_push_devices ADD COLUMN voice boolean DEFAULT false NOT NULL;
