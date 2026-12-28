-- The version before reads neither a request nor a line opened to request, so those lines go, with every tuple
-- they alone gave a service.
DELETE FROM public.designed_relations
WHERE NOT starts_with(object, service || '/')
    OR subject = 'service:?'
    OR starts_with(subject, 'approved:')
    OR (
        strpos(subject, ':') > 0
        AND (
            starts_with(subject, 'common/')
            OR split_part(subject, ':', 1) IN
                ('agency/machines', 'agency/cards', 'receiver/speech', 'web/raster', 'web/link-preview')
        )
        AND substr(subject, strpos(subject, ':') + 1) NOT IN ('*', '?')
    );

DELETE FROM public.relation_tuples t
WHERE t.created_by = 'designed' AND t.resource_type = 'bmo_object' AND t.subject_type = 'bmo_service'
    AND NOT EXISTS (
        SELECT 1 FROM public.designed_relations d
        WHERE d.subject = 'service:' || t.subject_id AND d.relation = t.relation AND d.object = t.resource_id
    );

DROP TABLE public.designed_decisions;
DROP TABLE public.designed_requests;
