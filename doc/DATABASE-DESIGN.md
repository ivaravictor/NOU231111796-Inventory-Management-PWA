# Database Design and Structure

## 1. Introduction

The inventory management system uses a hybrid database approach that combines browser-based IndexedDB storage with a cloud-hosted Supabase database.

IndexedDB provides local persistence for inventory records, while Supabase provides centralized cloud storage and authentication-related data management.

The database design supports product management, stock movement tracking, store membership, and user access control.

## 2. Database Technologies

| Database Technology | Purpose |
|---|---|
| IndexedDB | Local browser-based storage |
| Supabase Database | Cloud-hosted relational database |
| Supabase Authentication | User identity and session management |

## 3. Local Database Structure

The application creates a separate IndexedDB database for each store.

The database naming pattern is:

`Nou231111796InventoryDB_<store_id>`

The local database contains two object stores.

### 3.1 Products Object Store

The `products` object store stores locally maintained product information.

The object store uses an automatically generated numeric identifier as its local primary key.

Important record properties include:

| Property | Description |
|---|---|
| id | Local product identifier |
| name | Product name |
| category | Product category |
| quantity | Available stock quantity |
| sellingPrice | Product selling price |
| cloudId | Corresponding cloud product identifier |
| createdAt | Record creation timestamp |
| updatedAt | Last update timestamp |
| syncStatus | Local synchronization state |

### 3.2 Transactions Object Store

The `transactions` object store maintains records of inventory movements and sales.

It uses an automatically generated numeric local identifier.

Important record properties include:

| Property | Description |
|---|---|
| id | Local transaction identifier |
| productId | Associated local product identifier |
| cloudId | Corresponding cloud transaction identifier |
| cloudProductId | Associated cloud product identifier |
| productName | Product name associated with the transaction |
| type | Transaction type |
| quantity | Quantity involved |
| unitPrice | Unit price, where applicable |
| totalAmount | Total transaction amount, where applicable |
| note | Additional transaction information |
| createdAt | Transaction timestamp |
| syncStatus | Synchronization state |

The transactions object store also defines indexes for `productId` and `createdAt`.

## 4. Cloud Database Structure

Supabase provides the relational database used by the application.

The application interacts with the following database tables:

### 4.1 Profiles

The `profiles` table stores user profile information used by the application.

The application retrieves profile identifiers and email addresses when displaying store members.

| Field | Description |
|---|---|
| id | User profile identifier |
| email | User email address |

The exact database constraints and additional columns are defined by the Supabase schema.

### 4.2 Stores

The `stores` table represents registered business stores.

The application uses this table when checking the availability of the cloud database.

Store membership records reference the relevant store through `store_id`.

### 4.3 Store Members

The `store_members` table connects authenticated users to stores and defines their assigned roles.

| Field | Description |
|---|---|
| user_id | Authenticated user identifier |
| store_id | Associated store identifier |
| role | Assigned user role |
| created_at | Membership creation timestamp |

The application uses this table to identify the user's store and determine their application permissions.

### 4.4 Products

The cloud `products` table stores inventory product records.

The application uses the following fields in its cloud product operations:

| Field | Description |
|---|---|
| id | Cloud product identifier |
| user_id | User associated with the product |
| store_id | Store associated with the product |
| name | Product name |
| category | Product category |
| quantity | Available stock quantity |
| selling_price | Product selling price |
| created_at | Record creation timestamp |
| updated_at | Last update timestamp |

### 4.5 Inventory Transactions

The `inventory_transactions` table stores cloud-based inventory movement records.

The application uses transaction identifiers and store identifiers to retrieve and verify transaction records.

The transaction processing function receives information including:

- Transaction identifier.
- Store identifier.
- Product identifier.
- Transaction type.
- Quantity.
- Unit price.
- Total amount.
- Transaction note.
- Transaction timestamp.

The exact database column definitions, constraints, and additional fields should be confirmed against the deployed Supabase schema.

## 5. Database Relationships

The major relationships between the cloud database entities are described below.

- A store can have multiple members.
- A user can be associated with a store through the store membership record.
- A store can contain multiple products.
- A product can have multiple inventory transactions.
- A user profile is associated with an authenticated user identity.

### Relationship Overview

```mermaid
erDiagram
    PROFILES ||--o{ STORE_MEMBERS : has
    STORES ||--o{ STORE_MEMBERS : contains
    STORES ||--o{ PRODUCTS : owns
    PRODUCTS ||--o{ INVENTORY_TRANSACTIONS : records
    PROFILES ||--o{ PRODUCTS : creates
```

This diagram represents the application's logical relationships. Actual foreign-key constraints should be confirmed against the deployed database schema.

## 6. Local and Cloud Record Identification

The application maintains local identifiers and cloud identifiers for inventory records.

Local IndexedDB records use numeric identifiers generated by the browser database.

Cloud records use UUID-based identifiers.

The `cloudId` property associates a local record with its corresponding cloud record.

This arrangement allows the application to maintain local references while coordinating records with Supabase.

## 7. Synchronization Status Management

The application uses synchronization status values to track local record synchronization.

| Status | Meaning |
|---|---|
| pending | The record is awaiting successful cloud synchronization. |
| synced | The record has been successfully synchronized. |

The application updates local synchronization status after successful cloud operations.

Pending transaction recovery is also implemented to help identify and process records that may not have completed synchronization.

## 8. Database Security

Database security is an important part of the system design.

The following controls should be implemented and verified:

1. Supabase Authentication for user identity.
2. Store membership verification.
3. Role-based application permissions.
4. Row Level Security policies on protected database tables.
5. Store-level data access restrictions.
6. Appropriate protection of privileged database credentials.

The use of a publishable Supabase key in browser code does not replace the need for correctly configured database security policies.

## 9. Summary

The database design combines local and cloud storage to support inventory management operations.

IndexedDB provides local persistence, while Supabase provides centralized data storage, authentication, and cloud transaction processing.

The use of store membership records, product identifiers, transaction identifiers, and synchronization status information provides the foundation for managing inventory records across the local application and cloud database.