-- Additive migration; no seed data.
CREATE TABLE corporate_targets (
  year integer PRIMARY KEY CHECK(year BETWEEN 2000 AND 2099),
  amount bigint NOT NULL CHECK(amount BETWEEN 1 AND 9007199254740991),
  weights integer[] NOT NULL CHECK (
    array_ndims(weights)=1 AND array_lower(weights,1)=1 AND cardinality(weights)=4
    AND array_position(weights,NULL) IS NULL AND 0<=ALL(weights) AND 10000>=ALL(weights)
    AND weights[1]+weights[2]+weights[3]+weights[4]=10000
  ),
  monthly integer[] CHECK (
    array_ndims(monthly)=1 AND array_lower(monthly,1)=1 AND cardinality(monthly)=12
    AND array_position(monthly,NULL) IS NULL AND 0<=ALL(monthly) AND 10000>=ALL(monthly)
    AND monthly[1]+monthly[2]+monthly[3]=10000 AND monthly[4]+monthly[5]+monthly[6]=10000
    AND monthly[7]+monthly[8]+monthly[9]=10000 AND monthly[10]+monthly[11]+monthly[12]=10000
  ),
  version integer NOT NULL DEFAULT 1 CHECK(version>0),
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
