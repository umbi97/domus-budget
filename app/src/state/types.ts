/* The rows as the device stores them. Amounts are whole cents, quantities are
   millionths of a unit, unit prices are millionths of a cent: never a float. */

import type { Part } from '../core/split.js'

export interface Row {
  id: string
  created_at: string
  updated_at: string
  deleted: number
  device_id?: string
  /** Not acknowledged by the server yet. Never sent. */
  _pending?: number
  /** Why the server refused it. Never sent. */
  _conflict?: string
}

export interface Member extends Row {
  name: string
}

export interface Category extends Omit<Row, 'id'> {
  /** Null before the first sync: the starting set, shown and not stored. */
  id: string | null
  name: string
  icon: string
  sort_order: number
  subcategories: string[]
  /** The same with their ids. Absent until a server that has them sent it. */
  parts?: { id: string; name: string }[]
}

export type Direction = 'income' | 'expense'
/** What an entry is called on screen. A refund is stored as an expense below
    zero: see core/kinds.js. */
export type Kind = Direction | 'refund'

export interface Share {
  user_id: string
  share_cents: number
}

export interface Transaction extends Row {
  date: string
  amount_cents: number
  direction: Direction
  subject: string
  description: string
  /** Filled in as it is saved, from the names: see filed in core/categories.js. */
  category_id?: string
  category: string
  subcategory_id?: string
  subcategory: string
  shares: Share[]
}

export type InvoiceType = 'electronic' | 'manual'

export interface Invoice extends Row {
  user_id: string
  year: number
  number: number
  invoice_type: InvoiceType
  issue_date: string
  amount_cents: number
  subject: string
  payment_date: string | null
  notes: string
}

export interface Contract extends Row {
  user_id: string
  payment_date: string
  amount_cents: number
  contractor: string
  notes: string
}

export type Frequency = 'weekly' | 'monthly' | 'annual'
export type LedgerType = 'transaction' | 'invoice' | 'contract'

export interface Recurrence extends Row {
  record_type: LedgerType
  frequency: Frequency
  start_date: string
  end_date: string | null
  resume_date: string | null
  active: number
  template: {
    amount_cents: number
    direction?: Direction
    subject?: string
    description?: string
    category_id?: string
    category?: string
    subcategory_id?: string
    subcategory?: string
    user_ids?: string[]
    /** Instead of user_ids, when their parts are not equal. */
    split?: Part[]
    user_id?: string
    invoice_type?: InvoiceType
    contractor?: string
    notes?: string
  }
}

export type AssetClass =
  | 'etf' | 'fund' | 'equity' | 'bond' | 'crypto' | 'cash' | 'property' | 'other'

export interface Asset extends Row {
  name: string
  symbol: string
  asset_class: AssetClass
  account: string
  /** '' = the household. */
  user_id: string
  quantity_tracked: number
  icon: string
  sort_order: number
  notes: string
  closed: number
}

export type OperationKind = 'buy' | 'sell' | 'dividend' | 'fee'

export interface Operation extends Row {
  asset_id: string
  date: string
  kind: OperationKind
  quantity_micro: number
  amount_cents: number
  fees_cents: number
  notes: string
  linked_transaction_id: string | null
}

export interface Valuation extends Row {
  asset_id: string
  date: string
  unit_price_micro_cents: number
  source: 'manual' | 'quotes'
}

/** How much to spend in a month: see core/targets.js. */
export interface Target extends Row {
  /** '' = the household. */
  user_id: string
  /** '' = everything spent. */
  category_id: string
  /** yyyy-mm, the first it is for. */
  month: string
  /** 0 = none from then on. */
  amount_cents: number
}

/** One line of income or expenses, whatever it was recorded as: core/flows.js. */
export interface Flow {
  date: string
  cents: number
  kind: Direction
  source: 'transaction' | 'invoice' | 'contract'
  category_id?: string
  category?: string
  subcategory?: string
}

export interface Replica {
  users: Member[]
  categories: Category[]
  transactions: Transaction[]
  invoices: Invoice[]
  contracts: Contract[]
  recurrences: Recurrence[]
  assets: Asset[]
  investment_transactions: Operation[]
  valuations: Valuation[]
  targets: Target[]
}

export interface Tables {
  users: Member
  categories: Category & { id: string }
  transactions: Transaction
  invoices: Invoice
  contracts: Contract
  recurrences: Recurrence
  assets: Asset
  investment_transactions: Operation
  valuations: Valuation
  targets: Target
}

export type TableName = keyof Tables

export interface Budget {
  key: string
  remote_uid?: string
  remote_id?: string
  name: string
  base_url: string
  token?: string
  role: 'editor' | 'viewer'
  revoked?: boolean
}
