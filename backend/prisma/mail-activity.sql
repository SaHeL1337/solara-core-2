-- Run once after upgrading the game services. Safe to repeat.
-- Only label known game receipts. Preserve every report and its original read state.
CREATE OR REPLACE FUNCTION pg_temp.mail_report(payload text) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE STRICT AS $$
BEGIN
  RETURN payload::jsonb;
EXCEPTION WHEN data_exception THEN
  RETURN NULL;
END;
$$;

WITH reports AS MATERIALIZED (
  SELECT id, category, pg_temp.mail_report(body) AS r
  FROM "Message"
  WHERE "senderId" = '0' AND body LIKE '{%'
    AND category IN ('MINING', 'REPORT', 'SYSTEM')
    AND NOT tags && ARRAY['activity', 'defense', 'combat', 'scan', 'wormhole']
)
UPDATE "Message" m SET tags = array_append(m.tags, 'activity')
FROM reports
WHERE m.id = reports.id AND NOT m.tags @> ARRAY['activity'] AND (
  (reports.category = 'SYSTEM' AND r->>'type' IN ('QUEUE_COMPLETE', 'RESEARCH_COMPLETE'))
  OR (reports.category = 'MINING' AND (
    r->>'type' = 'BELT'
    OR (r->>'type' = 'FRONTIER' AND r ? 'received' AND r->>'message' NOT LIKE '%Storage was full%')
    OR (r->>'type' = 'MINING_DELIVERY' AND r->'collected' = r->'addition'
        AND (r->'collected'->'titanium' > '0'::jsonb OR r->'collected'->'silicate' > '0'::jsonb
             OR r->'collected'->'isotope' > '0'::jsonb))
  ))
  OR (reports.category = 'REPORT' AND (
    r->>'type' IN ('TRADE_DELIVERED', 'FREIGHT_DELIVERED')
    OR (r->>'type' = 'FREIGHT_RETURNED' AND NOT r ? 'lost')
    OR (r->>'type' = 'TRADE_ACCEPTED' AND r->>'message' = 'You accepted this offer. Delivery is underway.')
  ))
);
