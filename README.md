# Mobile Inventory Management System (PWA)

A Progressive Web Application (PWA) designed to help small retail businesses manage products, monitor stock levels, record inventory transactions, and maintain inventory records through a responsive web interface.

This project was developed as part of my B.Sc. Computer Science programme at the National Open University of Nigeria (NOUN).

## Project Overview

Small retail businesses often experience challenges with manual inventory tracking, inaccurate stock records, delayed stock updates, and limited access to inventory information.

This project addresses these challenges by developing a mobile-friendly inventory management application that combines cloud-based data management with browser-based local storage.

The application uses Supabase for authentication and cloud data management, while IndexedDB supports local data storage and offline functionality.

## Key Features

- **User Authentication:** Secure user sign-in using Supabase Authentication.
- **Role-Based Access Control (RBAC):** Different access permissions for owners, managers, and sales staff.
- **Product Management:** Register and manage product information.
- **Stock Management:** Record stock-in and stock-out transactions.
- **Inventory Monitoring:** Monitor available stock quantities.
- **Low-Stock Alerts:** Identify products whose stock levels require attention.
- **Transaction History:** Maintain records of inventory movements.
- **Local Data Storage:** Use IndexedDB for browser-based data persistence.
- **Progressive Web Application:** Support installation on compatible devices.
- **Cloud Integration:** Connect application data to Supabase.

## Technology Stack

| Technology | Purpose |
|---|---|
| HTML5 | Application structure |
| CSS3 | Styling and responsive interface |
| JavaScript | Application logic and functionality |
| Supabase | Authentication and cloud database |
| IndexedDB | Local browser storage |
| Progressive Web App (PWA) | Installable web application |
| Service Worker | PWA caching and offline support |
| Git | Version control |
| GitHub | Source code hosting and project documentation |

## System Architecture

The application combines local browser storage with cloud-based services.

### Main Components

1. **User Interface:** HTML, CSS, and JavaScript provide the application interface and user interactions.
2. **Authentication:** Supabase Authentication manages user sign-in and sessions.
3. **Database:** Supabase stores application records in the cloud.
4. **Local Storage:** IndexedDB provides browser-based storage for inventory data.
5. **Offline Support:** The Progressive Web Application architecture and service worker support offline access to cached application resources.
6. **Access Control:** Role-based permissions determine the actions available to different user categories.

### User Roles

| Role | Description |
|---|---|
| Owner | Has administrative access to inventory, transactions, sales summaries, staff management, and other permitted operations. |
| Manager | Has operational permissions based on the application's role configuration. |
| Sales Staff | Has access to permitted sales and inventory viewing operations. |

## Project Structure

```text
NOU231111796-Inventory-Management-PWA/
│
├── icons/
│   ├── icon-192.png
│   └── icon-512.png
│
├── .gitignore
├── app.js
├── auth.js
├── index.html
├── manifest.json
├── service-worker.js
├── styles.css
└── supabase-config.js
```

## Installation and Setup

### Requirements

- A modern web browser.
- A code editor such as Visual Studio Code.
- A Supabase account and configured project.
- A local development server.

### Setup Instructions

1. Clone the repository:

```bash
git clone https://github.com/ivaravictor/NOU231111796-Inventory-Management-PWA.git
```

2. Navigate into the project directory:

```bash
cd NOU231111796-Inventory-Management-PWA
```

3. Open the project in Visual Studio Code:

```bash
code .
```

4. Configure the Supabase project credentials in `supabase-config.js` using your own Supabase project URL and publishable key.

5. Ensure the required database tables, authentication configuration, and Row Level Security (RLS) policies are configured in Supabase.

6. Run the application using a local development server, such as the VS Code Live Server extension.

## Testing and Implementation

The application was implemented and subjected to functional testing.

The following functionality was successfully verified:

| Test | Result |
|---|---|
| User login | Passed |
| Product registration | Passed |
| Stock-in transaction | Passed |
| Stock-out transaction | Passed after troubleshooting |
| Inventory transaction history | Verified |
| Low-stock warning | Verified |

**Known testing limitation:** Staff invitation testing encountered an Edge Function request error. This functionality should not be considered successfully verified.

## Security Considerations

- Supabase publishable keys are intended for use in client-side applications.
- Secret keys and service-role credentials must never be committed to a public repository.
- Database access should be protected through properly configured Row Level Security (RLS) policies.
- User permissions should be enforced through appropriate application and database-level access controls.

## Future Improvements

Potential areas for further development include:

- Improving offline-to-cloud data synchronization.
- Completing and validating staff invitation functionality.
- Expanding inventory reporting and analytics.
- Improving automated application testing.
- Enhancing application security and performance.

## Author

**Victor Ivara**

B.Sc. Computer Science Student  
National Open University of Nigeria (NOUN)

GitHub: [@ivaravictor](https://github.com/ivaravictor)

## Academic Project

**Project Title:** Developing a Mobile Inventory Management System for Small Retail Businesses Using Progressive Web Application (PWA) Technology.

**Institution:** National Open University of Nigeria (NOUN)