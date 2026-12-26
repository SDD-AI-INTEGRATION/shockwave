-- Initial company identity; source: https://www.sdd.co.id/ (company information).
-- Preserve any nonblank custom values already entered by an administrator.
INSERT INTO document_identity(singleton,identity)
VALUES(true,'{"companyName":"PT Swadharma Duta Data","companyAddress":"Jl. Dewi Sartika No. 262, Cawang, Kramat Jati, Jakarta Timur, DKI Jakarta 13630, Indonesia","companyEmail":"contact@swadharma.com","description":"Penyedia solusi dan layanan teknologi informasi."}'::jsonb)
ON CONFLICT(singleton) DO UPDATE SET identity=excluded.identity
WHERE NOT EXISTS (
  SELECT 1 FROM jsonb_each_text(document_identity.identity)
  WHERE COALESCE(btrim(value),'') <> ''
);
