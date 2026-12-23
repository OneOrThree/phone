CREATE INDEX web_orders_paid_events ON web_orders(paid_at, id) WHERE paid_at IS NOT NULL;
CREATE INDEX web_orders_refund_events ON web_orders(refunded_at, id) WHERE refunded_at IS NOT NULL;
