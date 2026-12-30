-- Managed mode keeps historical orders intact. Only verified subscription periods
-- participate in entitlement, renewal, gift and directory calculations.
CREATE OR REPLACE VIEW teacher_periods AS
SELECT p.* FROM periods p
JOIN orders o ON o.id=p.ordered AND o.space=p.space
WHERE o.sku<>'solo'
   OR (o.kind='bos_gift' AND o.status='gift'
       AND EXISTS (SELECT 1 FROM solo_gifts g WHERE g.ordered=o.id))
   OR (o.kind='hupijiao' AND o.status='granted'
       AND EXISTS (SELECT 1 FROM receipts r WHERE r.ordered=o.id
                   AND r.provider=o.kind AND r.amount=o.amount AND r.paid=o.paid));

-- Imported shared students are manageable before they create a private space.
-- The personal space wins once created. Never give an operator access to shared coursework.
CREATE OR REPLACE VIEW teacher_directory AS
SELECT DISTINCT ON (a.id) a.id,a.login,a.login_blocked,m.joined,s.id AS space,
       (s.owner<>a.id) AS pending_workspace
FROM accounts a JOIN members m ON m.actor=a.id JOIN spaces s ON s.id=m.space
WHERE NOT a.demo AND NOT a.native_admin AND a.verifier IS NOT NULL AND NOT s.demo
  AND m.role='student' AND m.revoked IS NULL
  AND ((s.owner=a.id AND s.kind='family') OR (s.owner<>a.id AND a.native_id IS NOT NULL))
ORDER BY a.id,(s.owner=a.id) DESC,m.joined,s.id;
