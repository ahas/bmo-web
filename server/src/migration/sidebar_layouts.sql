-- How an account arranged its sidebar (docs/accounts.md, 「A person's sidebar arrangement」), by its console login,
-- with the user where the sign-in has one: one JSON document. An account that never arranged it has no row.
CREATE TABLE public.web_sidebar_layouts (
    user_name text PRIMARY KEY,
    user_id bigint,
    layout text NOT NULL,
    updated_at bigint NOT NULL
);
