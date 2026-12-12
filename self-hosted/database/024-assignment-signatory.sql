UPDATE workspace_documents
SET data=jsonb_set(data,'{fields}',
  ((data->'fields') - 'signer' - 'signerUnit')
  || CASE WHEN NOT (data->'fields' ? 'signerName') AND data->'fields' ? 'signer'
          THEN jsonb_build_object('signerName',data->'fields'->>'signer') ELSE '{}'::jsonb END
  || CASE WHEN NOT (data->'fields' ? 'signerDepartment') AND data->'fields' ? 'signerUnit'
          THEN jsonb_build_object('signerDepartment',data->'fields'->>'signerUnit') ELSE '{}'::jsonb END)
WHERE kind='assignment' AND jsonb_typeof(data->'fields')='object'
  AND (data->'fields' ? 'signer' OR data->'fields' ? 'signerUnit');
