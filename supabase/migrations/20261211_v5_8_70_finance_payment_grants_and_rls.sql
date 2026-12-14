-- Restore the table privileges required by the Finance and ABA screens.
-- RLS remains the row-level boundary for every grant below.

GRANT SELECT ON TABLE public.payment_transactions TO authenticated;

GRANT SELECT, INSERT ON TABLE public.expense_records TO authenticated;

GRANT SELECT, INSERT, DELETE ON TABLE public.finance_categories TO authenticated;

-- Finance managers must also be able to read the ledger they manage.
DROP POLICY IF EXISTS expense_records_select_branch ON public.expense_records;
CREATE POLICY expense_records_select_branch
ON public.expense_records
FOR SELECT
TO authenticated
USING (
  public.yukk_can_operate_branch(branch_id)
  AND (
    public.has_permission('finance.view')
    OR public.has_permission('reports.view')
    OR public.has_permission('finance.manage')
  )
);

-- Keep the system Owner restricted to global (unowned) branches.
-- Admin and Staff access stays scoped to branches they can operate.
DROP POLICY IF EXISTS finance_categories_select_branch ON public.finance_categories;
CREATE POLICY finance_categories_select_branch
ON public.finance_categories
FOR SELECT
TO authenticated
USING (
  (
    public.is_owner_user()
    AND EXISTS (
      SELECT 1
      FROM public.branches AS b
      WHERE b.id = finance_categories.branch_id
        AND b.owner_admin_id IS NULL
    )
  )
  OR
  (
    public.yukk_can_operate_branch(branch_id)
    AND (
      public.has_permission('finance.manage')
      OR public.has_permission('finance.view')
      OR public.has_permission('reports.view')
    )
  )
);

DROP POLICY IF EXISTS finance_categories_insert_manage ON public.finance_categories;
CREATE POLICY finance_categories_insert_manage
ON public.finance_categories
FOR INSERT
TO authenticated
WITH CHECK (
  created_by = auth.uid()
  AND (
    (
      public.is_owner_user()
      AND EXISTS (
        SELECT 1
        FROM public.branches AS b
        WHERE b.id = finance_categories.branch_id
          AND b.owner_admin_id IS NULL
      )
    )
    OR
    (
      public.yukk_can_operate_branch(branch_id)
      AND public.has_permission('finance.manage')
    )
  )
);

DROP POLICY IF EXISTS finance_categories_delete_manage ON public.finance_categories;
CREATE POLICY finance_categories_delete_manage
ON public.finance_categories
FOR DELETE
TO authenticated
USING (
  (
    public.is_owner_user()
    AND EXISTS (
      SELECT 1
      FROM public.branches AS b
      WHERE b.id = finance_categories.branch_id
        AND b.owner_admin_id IS NULL
    )
  )
  OR
  (
    public.yukk_can_operate_branch(branch_id)
    AND public.has_permission('finance.manage')
  )
);
