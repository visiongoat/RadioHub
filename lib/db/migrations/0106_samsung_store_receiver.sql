-- The store build uses a third Samsung application ID.
ALTER TABLE user_devices DROP CONSTRAINT IF EXISTS user_devices_receiver_identity_check;
ALTER TABLE user_devices ADD CONSTRAINT user_devices_receiver_identity_check CHECK (
  (receiver_uuid IS NULL AND receiver_application IS NULL) OR
  (receiver_uuid ~* '^uuid:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
   AND receiver_uuid IS NOT NULL AND receiver_application IS NOT NULL
   AND receiver_application IN ('MgRadioDev.MegaRadioTVAPP','lJoKY533ah.MegaRadioTVAPP','MRtvTxhOUS.MegaRadioTVAPP'))
);
