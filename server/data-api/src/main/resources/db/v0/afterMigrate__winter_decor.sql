-- 기본 판매본과 기존 운영자 판매본 모두 보존한다. 이미 발행한 장식은 재발행하지 않는다.
DO $$
DECLARE prior bigint; next_version bigint;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns
        WHERE table_name='reward_attempts' AND column_name='christmas') THEN RETURN; END IF;
    PERFORM pg_advisory_xact_lock(182212017, 1);
    SELECT publication_version INTO prior FROM shop_catalog_active_publication FOR UPDATE;
    IF prior IS NULL OR EXISTS (SELECT 1 FROM shop_product_revisions WHERE product_id='winter.lantern')
        THEN RETURN; END IF;
    SELECT max(version)+1 INTO next_version FROM shop_catalog_publications;
    INSERT INTO shop_catalog_publications(version) VALUES (next_version);
    INSERT INTO shop_product_revisions(product_id,revision,price,required_product_id)
    VALUES ('winter.lantern',1,90,'christmas'),('winter.gifts',1,180,'christmas'),
           ('winter.snowcat',1,180,'christmas'),('winter.tree',1,450,'christmas');
    INSERT INTO shop_catalog_publication_entries(publication_version,product_id,product_revision,category,display_order)
    SELECT next_version,product_id,product_revision,category,display_order
    FROM shop_catalog_publication_entries WHERE publication_version=prior;
    INSERT INTO shop_catalog_publication_entries(publication_version,product_id,product_revision,category,display_order)
    SELECT next_version,product_id,revision,'personal',
           (SELECT coalesce(max(display_order),0) FROM shop_catalog_publication_entries WHERE publication_version=prior)
           + row_number() OVER(ORDER BY price,product_id)
    FROM shop_product_revisions WHERE required_product_id='christmas' AND revision=1;
    UPDATE shop_catalog_publications SET retired_at=now() WHERE version=prior;
    UPDATE shop_catalog_active_publication SET publication_version=next_version,activated_at=now();
END $$;
