-- YUKK POS: Admin void sale and restore stock atomically.
-- Keeps the original sale/items for audit; does not delete financial history.
alter table public.sales
  add column if not exists voided_at timestamptz,
  add column if not exists voided_by uuid references public.profiles(id) on delete set null,
  add column if not exists void_reason text;

create or replace function public.yukk_admin_void_sale(p_sale_id uuid,p_reason text)
returns jsonb language plpgsql security definer set search_path=public
as $$
declare
  v_sale public.sales%rowtype;
  v_line public.sale_items%rowtype;
  v_payment record;
  v_qty integer;
  v_restored integer := 0;
begin
  if auth.uid() is null or not public.is_active_user() then raise exception 'Active account required'; end if;
  if not public.is_active_admin_user() then raise exception 'Only active Admin can void sales'; end if;
  if coalesce(length(trim(p_reason)),0)=0 then raise exception 'Void reason is required'; end if;

  select * into v_sale from public.sales where id=p_sale_id for update;
  if not found then raise exception 'Sale not found'; end if;
  if not exists (
    select 1 from public.branches b
    where b.id=v_sale.branch_id and b.owner_admin_id=auth.uid() and public.can_access_branch(b.id)
  ) then raise exception 'Sale belongs to another business or branch'; end if;
  if v_sale.payment_status='void' or v_sale.voided_at is not null then raise exception 'Sale has already been voided'; end if;
  if v_sale.payment_status not in ('paid','pending') then raise exception 'Only paid or pending sales can be voided'; end if;
  if exists(select 1 from public.sale_returns r where r.sale_id=v_sale.id) then
    raise exception 'Sale already has a return; use the return workflow instead';
  end if;

  if exists(select 1 from public.payment_transactions pt where pt.sale_id=v_sale.id and pt.status='paid') then
    raise exception 'Gateway payment is already paid; process a refund instead';
  end if;

  for v_payment in
    select id,status from public.payment_transactions where sale_id=v_sale.id for update
  loop
    if v_payment.status='pending' then
      update public.payment_transactions set status='cancelled',updated_at=now()
      where id=v_payment.id and status='pending';
    end if;
  end loop;

  for v_line in select * from public.sale_items where sale_id=v_sale.id order by id loop
    v_qty:=coalesce(v_line.quantity,0);
    if v_line.product_id is not null and v_qty>0 then
      update public.branch_inventory set quantity=quantity+v_qty,updated_at=now()
      where branch_id=v_sale.branch_id and product_id=v_line.product_id;
      if not found then raise exception 'Inventory row missing for product %',v_line.product_id; end if;
      insert into public.stock_movements(branch_id,product_id,movement_type,quantity_delta,reference,created_by)
      values(v_sale.branch_id,v_line.product_id,'sale_void',v_qty,v_sale.invoice_no,auth.uid());
      v_restored:=v_restored+v_qty;
    end if;
  end loop;

  update public.sales set payment_status='void',voided_at=now(),voided_by=auth.uid(),void_reason=trim(p_reason)
  where id=v_sale.id;

  insert into public.activity_logs(user_id,action,entity,entity_id,metadata)
  values(auth.uid(),'sale_void','sale',v_sale.id::text,
    jsonb_build_object('invoice_no',v_sale.invoice_no,'branch_id',v_sale.branch_id,
      'reason',trim(p_reason),'restored_quantity',v_restored,'previous_payment_status',v_sale.payment_status));

  return jsonb_build_object('success',true,'sale_id',v_sale.id,'invoice_no',v_sale.invoice_no,'restored_quantity',v_restored);
end;
$$;

revoke all on function public.yukk_admin_void_sale(uuid,text) from public;
grant execute on function public.yukk_admin_void_sale(uuid,text) to authenticated;
