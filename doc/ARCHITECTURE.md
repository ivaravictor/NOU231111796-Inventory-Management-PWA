# System Architecture

## 1. Introduction

The Mobile Inventory Management System is designed using a client-side Progressive Web Application (PWA) architecture integrated with cloud-based backend services.

The architecture combines browser technologies, local database storage, cloud authentication, and remote database services to support inventory management operations for small retail businesses.

The system uses JavaScript to coordinate application operations, IndexedDB for local data persistence, and Supabase for authentication and cloud data management.

## 2. Architectural Overview

The application consists of five major components:

1. Presentation Layer
2. Application Logic Layer
3. Local Data Storage Layer
4. Cloud Backend Layer
5. Progressive Web Application Layer

### Architecture Diagram

```mermaid
flowchart TD
    A[User / Staff] --> B[Presentation Layer]
    B --> C[Application Logic - JavaScript]

    C --> D[Authentication and RBAC]
    D --> E[Supabase Authentication]

    C --> F[Local Database Layer]
    F --> G[IndexedDB]

    C --> H[Cloud Data Layer]
    H --> I[Supabase Database]

    G <--> H

    J[Service Worker] --> K[PWA Caching]
    K --> B
    L[Web App Manifest] --> B
```

## 3. Presentation Layer

The presentation layer provides the user interface through which users interact with the inventory management system.

It is implemented using:

- HTML5
- CSS3
- JavaScript

Its responsibilities include:

- Displaying inventory records.
- Providing product registration forms.
- Displaying stock movement information.
- Presenting transaction history.
- Displaying low-stock warnings.
- Providing user authentication interfaces.

The interface is designed to support use on compatible mobile and desktop browsers.

## 4. Application Logic Layer

The application logic layer is implemented primarily in JavaScript.

The main application file, `app.js`, handles inventory operations, database interactions, stock calculations, and synchronization processes.

The authentication file, `auth.js`, manages authentication-related operations, store membership, and role-based permissions.

Major application operations include:

- Product registration and modification.
- Stock-in and stock-out processing.
- Sales recording.
- Inventory transaction management.
- Store membership verification.
- Permission checking.
- Local and cloud data synchronization.

## 5. Authentication and Access Control

Supabase Authentication provides user sign-in and session management.

After authentication, the application retrieves the user's store membership from the `store_members` table.

The application identifies the user's store and assigned role before initializing the corresponding inventory database.

Three user roles are defined:

| Role | Access Description |
|---|---|
| Owner | Inventory management, sales, transaction viewing, staff management and other administrative permissions. |
| Manager | Inventory operations, sales and transaction viewing, subject to assigned permissions. |
| Sales Staff | Inventory viewing, transaction viewing and sales recording. |

The application implements a centralized permission system to determine whether a user can perform a particular operation.

Database-level authorization must also be enforced through appropriate Supabase Row Level Security policies.

## 6. Local Database Layer

IndexedDB provides persistent browser-based storage for inventory records.

The application creates a separate database for each store using its store identifier.

The database contains two object stores:

- `products`
- `transactions`

This approach separates inventory records belonging to different stores within the browser's local storage.

IndexedDB supports local data retrieval, product management, stock operations, and transaction persistence.

## 7. Cloud Backend Layer

Supabase provides the application's cloud backend services.

Its responsibilities include:

- User authentication.
- Store membership management.
- Product record storage.
- Inventory transaction storage.
- Cloud-based data synchronization.

The application interacts with Supabase through its JavaScript client library.

Inventory transaction processing uses a database function named `process_inventory_transaction` to submit and process stock movements in the cloud.

## 8. Data Synchronization

The application maintains local inventory records and corresponding cloud records.

Synchronization operations use cloud identifiers to associate local records with their cloud counterparts.

The application also maintains synchronization status information, including:

- `pending`
- `synced`

When a local record requires synchronization, it can be marked as pending until the corresponding cloud operation succeeds.

The synchronization process includes:

1. Preparing local records for cloud synchronization.
2. Assigning cloud identifiers to local records.
3. Uploading eligible records to Supabase.
4. Retrieving cloud inventory records.
5. Updating local records with cloud information.
6. Updating synchronization status.
7. Recovering pending transactions where necessary.

This approach supports the coordination of locally stored inventory information and cloud-based records.

## 9. Progressive Web Application Layer

The application includes PWA components that support installation and browser-based application caching.

The major components are:

- `manifest.json`: Defines application metadata and installation-related settings.
- `service-worker.js`: Handles service-worker registration and application resource caching.
- Application icons: Provide visual identity for supported installation environments.

The service worker supports access to cached application resources. This should not be interpreted as proof that every inventory operation is available offline.

## 10. Security Considerations

The application uses Supabase Authentication and application-level role permissions.

Important security considerations include:

- Protecting authenticated user sessions.
- Verifying store membership before loading store-specific information.
- Restricting application operations according to assigned roles.
- Isolating local databases by store identifier.
- Applying Row Level Security policies to cloud database tables.
- Protecting secret keys and privileged credentials.

Client-side role checks should not replace database-level authorization.

## 11. Summary

The system adopts a browser-based application architecture supported by local storage and cloud backend services.

The integration of JavaScript, IndexedDB, Supabase, and PWA technologies provides a foundation for inventory management, user authentication, store-based access control, and data synchronization.