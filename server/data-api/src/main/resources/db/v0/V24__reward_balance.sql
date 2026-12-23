ALTER TABLE daily_rewards ADD COLUMN attendance_bonus boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX daily_attendance_bonus ON daily_rewards(user_id,reward_day) WHERE attendance_bonus;
UPDATE commerce_policy
SET document = (document::jsonb || '{"slots":[20,20,30,30,40,40,60],"adFish":30,"limit":5,"cooldown":5}'::jsonb)::text
WHERE revision=1;
CREATE TABLE reward_visits (
    day date NOT NULL, user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY (day,user_id)
);
