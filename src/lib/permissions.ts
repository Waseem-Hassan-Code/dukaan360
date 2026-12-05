/**
 * What each staff role may do. The owner can do everything; managers run the
 * shop day to day; cashiers sell. Two owner switches widen the cashier role.
 */
export type Role = 'owner' | 'manager' | 'cashier';

export type Permission =
  | 'sell'
  | 'discount'
  | 'priceOverride'
  | 'returns'
  | 'orders'
  | 'receivePayment'
  | 'payOut'
  | 'accountsEdit'
  | 'productsEdit'
  | 'stockAdjust'
  | 'purchases'
  | 'expenses'
  | 'drawer'
  | 'counts'
  | 'labels'
  | 'reports'
  | 'viewCost'
  | 'export'
  | 'settings'
  | 'staff'
  | 'backup';

export const ROLE_LABELS: Record<Role, string> = { owner: 'Owner', manager: 'Manager', cashier: 'Cashier' };

export const ROLE_HINTS: Record<Role, string> = {
  owner: 'Everything, including staff, settings, backup and the account',
  manager: 'Runs the shop: prices, stock, purchases, expenses, reports. Not staff, settings or backup',
  cashier: 'Sells, takes payments, uses the cash drawer, books orders',
};

export const PERMISSION_LABELS: Record<Permission, string> = {
  sell: 'Make sales',
  discount: 'Give discounts',
  priceOverride: 'Change a price at the till',
  returns: 'Take returns and refund',
  orders: 'Book orders and quotations',
  receivePayment: 'Receive payments on accounts',
  payOut: 'Pay suppliers and accounts',
  accountsEdit: 'Add and edit customers and suppliers',
  productsEdit: 'Add and edit products and prices',
  stockAdjust: 'Adjust stock and write off',
  purchases: 'Record purchases',
  expenses: 'Record expenses',
  drawer: 'Open and close the cash drawer',
  counts: 'Count stock',
  labels: 'Print labels',
  reports: 'See reports and profit',
  viewCost: 'See cost prices and profit',
  export: 'Export data',
  settings: 'Change settings',
  staff: 'Manage staff and PINs',
  backup: 'Backup, restore and the account',
};

const MANAGER: Permission[] = [
  'sell',
  'discount',
  'priceOverride',
  'returns',
  'orders',
  'receivePayment',
  'payOut',
  'accountsEdit',
  'productsEdit',
  'stockAdjust',
  'purchases',
  'expenses',
  'drawer',
  'counts',
  'labels',
  'reports',
  'viewCost',
  'export',
];

const CASHIER: Permission[] = ['sell', 'orders', 'receivePayment', 'drawer', 'labels'];

export type PermissionOptions = { cashierCanDiscount: boolean; cashierCanReturn: boolean };

export function can(role: Role | null | undefined, perm: Permission, opts: PermissionOptions): boolean {
  if (!role) return false;
  if (role === 'owner') return true;
  if (role === 'manager') return MANAGER.includes(perm);
  if (perm === 'discount') return opts.cashierCanDiscount;
  if (perm === 'returns') return opts.cashierCanReturn;
  return CASHIER.includes(perm);
}

export function permissionsOf(role: Role, opts: PermissionOptions): Permission[] {
  return (Object.keys(PERMISSION_LABELS) as Permission[]).filter((p) => can(role, p, opts));
}
