-- 기본 데이터 콜백 뒤 최초 판매본만 새 버전으로 전환한다. 기존 발행본과 주문은 그대로 둔다.
DO $$
BEGIN
    IF to_regclass('commerce_policy') IS NULL OR NOT EXISTS (SELECT 1 FROM information_schema.columns
        WHERE table_name='daily_rewards' AND column_name='attendance_bonus') THEN RETURN; END IF;
    PERFORM pg_advisory_xact_lock(182212017, 1);
    IF NOT EXISTS (SELECT 1 FROM commerce_policy WHERE revision=1 AND document::jsonb->'products'='[]'::jsonb)
        OR NOT EXISTS (SELECT 1 FROM shop_catalog_active_publication WHERE publication_version=1)
        OR EXISTS (SELECT 1 FROM shop_catalog_publications WHERE version>1 OR retired_at IS NOT NULL OR invalidated_at IS NOT NULL)
        OR EXISTS (SELECT 1 FROM shop_product_revisions WHERE revision>1 OR product_id='christmas')
    THEN RETURN;
    END IF;

    INSERT INTO shop_catalog_publications(version) VALUES (2);
    INSERT INTO shop_product_revisions(product_id,revision,price,required_building,required_product_id,preview_media_key)
    SELECT r.product_id,2,CASE WHEN r.product_id LIKE 'strawberry-%' THEN 450
           WHEN i.rarity='legendary' THEN 900 WHEN i.rarity='rare' THEN 450
           WHEN i.rarity='uncommon' THEN 180 ELSE 90 END,
           r.required_building,r.required_product_id,r.preview_media_key
    FROM shop_product_revisions r
    LEFT JOIN customization_reward_items i ON i.product_id=r.product_id AND i.revision=2
    WHERE r.revision=1 AND (r.product_id LIKE 'strawberry-%' OR r.product_id LIKE 'cust.head.%'
                            OR r.product_id LIKE 'cust.neck.%');
    INSERT INTO shop_product_revisions(product_id,revision,price) VALUES ('christmas',1,1800);
    INSERT INTO shop_catalog_publication_entries(publication_version,product_id,product_revision,category,display_order)
    SELECT 2,e.product_id,coalesce(r.revision,e.product_revision),e.category,e.display_order
    FROM shop_catalog_publication_entries e LEFT JOIN shop_product_revisions r ON r.product_id=e.product_id AND r.revision=2
    WHERE e.publication_version=1;
    INSERT INTO shop_catalog_publication_entries VALUES(2,'christmas',1,'island',99);

    UPDATE commerce_policy SET document=jsonb_set(document::jsonb,'{products}',(
      SELECT jsonb_agg(jsonb_build_object('id',r.product_id,'fish',r.price,'rank',e.display_order,
        'won',CASE WHEN e.category='island' AND r.product_id<>'christmas' THEN 0
          WHEN r.price=90 THEN 900 WHEN r.price=180 THEN 1500 WHEN r.price=450 THEN 2900
          WHEN r.price=900 THEN 4900 ELSE 7900 END,
        'discount',0,'hidden',false,'ad',true,'starts','','ends','') ORDER BY r.product_id)
      FROM shop_catalog_publication_entries e JOIN shop_product_revisions r
        ON r.product_id=e.product_id AND r.revision=e.product_revision
      WHERE e.publication_version=2 AND (r.revision=2 OR r.product_id='christmas')
    ))::text;
    UPDATE shop_catalog_publications SET retired_at=now() WHERE version=1;
    UPDATE shop_catalog_active_publication SET publication_version=2,activated_at=now();
END $$;
