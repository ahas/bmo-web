-- The relations each service declares it needs (docs/accounts.md, 「Relations」): a tuple a declaration wrote stands
-- in `relation_tuples` under the giver `designed`, and these rows are what each service declared, so a tuple two
-- services declared stays while one of them still does.
CREATE TABLE public.designed_relations (
    service text NOT NULL,
    subject text NOT NULL,
    relation text NOT NULL,
    object text NOT NULL,
    why text NOT NULL,
    PRIMARY KEY (service, subject, relation, object)
);
