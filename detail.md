# Kavala Hub - Project Architecture & Volunteer Verification Workflow

Kavala is a hyper-local, community-driven marketplace designed to connect buyers, sellers, and delivery volunteers in Kerala, India. This document explains the project structure, user roles, technical components, and specifically, the volunteer verification flow, including where uploaded documents are stored and how admins verify them.

---

## 1. Project Overview & Tech Stack

### Tech Stack
*   **Frontend Library**: React (with TypeScript)
*   **Build Tool**: Vite (configured with `@tailwindcss/vite` for Tailwind CSS v4)
*   **Database & Backend**: Firebase Suite:
    *   **Firebase Authentication**: Phone-number authentication with ReCAPTCHA.
    *   **Cloud Firestore**: Real-time NoSQL database for profiles, products, and order data.
    *   **Firebase Cloud Storage**: Secure object storage for uploading volunteer verification documents.
*   **Design & UI**: Custom styling with Tailwind CSS v4, Lucide React icons, and Radix UI primitives.

### Directory Structure
*   `src/app/App.tsx`: The primary container containing all screens, application routing, state management, and business logic.
*   `src/firebase.ts`: Configuration file establishing connections with Firebase (Auth, Firestore, Storage).
*   `src/app/components/ui/`: Modular Shadcn/Radix components (dialogs, tables, sliders, calendars, etc.) for UI uniformity.
*   `src/styles/`: Design styles and font layouts imported by Vite.

---

## 2. System Architecture & Role-Based Workflows

The application supports four primary user roles, each with distinct dashboards and lifecycles:

```mermaid
graph TD
    A[User Signs Up / Logs In] --> B{Determine User Role}
    B -->|BUYER| C[Buyer Home Screen]
    B -->|SELLER| D[Seller Dashboard]
    B -->|VOLUNTEER| E{Check Verification Status}
    B -->|ADMIN| F[Admin Verification Panel]

    E -->|Approved| G[Volunteer Dashboard]
    E -->|Pending / Under Review| H[Application Review Screen]
    E -->|Rejected| I[Application Rejected Screen]
    E -->|No Application| J[Volunteer Registration Form]
```

### User Roles
1.  **Buyer (`BUYER`)**:
    *   Browses local products and filters them by category (*Farm Fresh*, *Palaharangal / Snacks*, *Local Kada / Stores*, *Handcrafted*).
    *   Adds items from a single seller to their cart (internally referred to as a **Sanchi**).
    *   Places orders, tracks status, and receives a unique 4-digit OTP code to verify completion upon delivery.
2.  **Seller (`SELLER`)**:
    *   Lists, edits, and toggles stock status for products.
    *   Manages the order pipeline: accepts incoming orders (`PENDING` -> `ACCEPTED`), marks them as `READY` for volunteer pickup, and tracks active deliveries.
3.  **Delivery Volunteer (`VOLUNTEER`)**:
    *   Goes online/offline via an active toggle switch.
    *   Views nearby orders that are `READY FOR PICKUP`.
    *   Accepts orders, picks up items from the seller, delivers them to the buyer, and marks the delivery as `COMPLETED` by entering the buyer's 4-digit OTP.
4.  **Admin (`ADMIN`)**:
    *   Reviews, approves, and rejects volunteer registration requests.
    *   Provides feedback/rejection reasons directly to candidates.

---

## 3. Volunteer Verification Page: Document Storage Strategy

When a volunteer candidate fills out the registration form, they select their availability (Full-time or Part-time), confirm they are 18+ with a valid license, and upload two images:
1.  **Government ID** (Aadhaar / PAN / Passport)
2.  **Driving License (DL)**

### Storage Implementation

The document uploading process is controlled by the `uploadDocument()`, `compressImage()`, and `uploadDocumentWithRetry()` functions inside `src/app/App.tsx`. The system implements client-side compression *before* uploading and parallel uploads to maximize efficiency on weak connections.

```mermaid
sequenceDiagram
    participant User as Volunteer App
    participant Storage as Firebase Storage
    participant Firestore as Firestore Database

    User->>User: Selects Files (ID & DL)
    User->>User: Triggers handleSubmit()
    User->>User: Compresses both files locally to max 1200px @ 80% JPEG quality
    Note over User,Storage: Parallel Upload (Promise.all)
    User->>Storage: uploadDocument() triggers in parallel
    alt Success
        Storage-->>User: Returns Private HTTPS URL
    else Failure (Network flakiness)
        User->>User: Retries upload up to 3 times with exponential backoff
    end
    User->>Firestore: Writes profile document with idDocUrl & licenseDocUrl (dropped base64 fallback)
```

#### A. Client-Side Pre-Compression
*   **Compression Rules**: Resizes the image so its maximum width or height is **1200 pixels** and exports it as a JPEG at **80% quality** using `canvas.toBlob()`.
*   **Performance Impact**: Downsizes files from multi-megabyte raw photos to lightweight blobs (~100–250 KB) *before* the upload starts. This reduces bandwidth requirements and speeds up transmission for users on weak connections.

#### B. Parallel Uploads & Robust Retries
*   **Parallel Execution**: The Government ID and Driving License uploads are executed concurrently using `Promise.all` instead of sequentially.
*   **Exponential Backoff**: If an upload attempt fails, the application automatically retries up to 3 times, doubling the wait delay between attempts (1s, 2s, 4s).
*   **No Base64 Fallback**: Inlined base64 strings have been removed from the Firestore document updates. This prevents document size bloat and eliminates safety concerns surrounding government ID exposure in standard profile document reads.
*   **Path Structure**: `volunteer_docs/${userId}/${fieldName}_${Date.now()}.jpg`
    *   `${userId}`: The unique identifier matching the volunteer's Firebase authentication ID.
    *   `${fieldName}`: Identifies the document type (`id_doc` or `license_doc`).
    *   `${Date.now()}`: A millisecond timestamp preventing document name collisions during re-applications.

---

## 4. Admin Verification Workflow

Admins review applications through the **Admin Panel** (`admin-panel`), which displays a real-time layout divided into pending, approved, and rejected categories.

```mermaid
stateDiagram-v2
    [*] --> Submitted: Volunteer Submits Form (status: 'pending')
    Submitted --> Approved: Admin clicks "Approve Volunteer"
    Submitted --> Rejected: Admin clicks "Reject Application" (adds rejection reason)
    
    Approved --> Rejected: Revoke & Reject
    Rejected --> Approved: Override & Approve
    
    Rejected --> Reset: Volunteer clicks "Update Documents & Re-apply"
    Reset --> [*]: status: null (Registration form re-opens)
```

### Actionable Steps for Verification
1.  **Accessing the Admin Panel**:
    *   **In Production**: Users with `profiles/{userId}/role == "ADMIN"` are automatically redirected to `admin-panel` upon login. The dev-only bypass button is completely compiled out and stripped.
    *   **In Development/Testing**: A bypass button labeled **Admin Portal (Dev Only) (🔑)** is available at the bottom of the login screen, gated by Vite's `import.meta.env.DEV` compiler flag.
2.  **Listing Applications**:
    *   The Admin panel runs a real-time listener (`onSnapshot`) listening to profiles containing the role `VOLUNTEER`:
        ```typescript
        const q = query(collection(db, "profiles"), where("role", "==", "VOLUNTEER"));
        ```
    *   Profiles are sorted to show pending reviews first.
3.  **Inspecting Documents**:
    *   Under each pending applicant, the admin is presented with the user's name, phone, availability type, and confirmation that they checked the age policy.
    *   Under **Documents submitted**, preview boxes render the Government ID and Driving License.
    *   **Click-to-Zoom**: Clicking a preview image triggers a full-screen overlay modal (`previewImage`), which renders the target document clearly at high resolution.
4.  **Approving the Volunteer**:
    *   The admin clicks **Approve Volunteer**, calling `handleApprove(id)`.
    *   This issues a Firestore write transaction to update the profile document:
        ```typescript
        await updateDoc(doc(db, "profiles", id), {
            status: "approved",
            rejectionReason: null
        });
        ```
    *   *Real-time Effect*: The volunteer's app immediately updates, rendering the **Volunteer Dashboard** and granting them access to delivery orders.
5.  **Rejecting the Application**:
    *   The admin clicks **Reject Application**, triggering a prompt requesting a reason for refusal.
    *   Upon typing the reason (e.g. *"Driving License is blur/unreadable"*) and clicking submit, `handleRejectSubmit()` is executed:
        ```typescript
        await updateDoc(doc(db, "profiles", rejectId), {
            status: "rejected",
            rejectionReason: reason.trim()
        });
        ```
    *   *Real-time Effect*: The volunteer's page updates to display the rejection explanation. They are presented with an **Update Documents & Re-apply** button, which resets `status` to `null`, allowing them to upload corrected files.
6.  **Revoking & Overriding Statuses**:
    *   **Revocation**: If an approved volunteer needs to be suspended, the admin can click **Revoke & Reject Application** under the approved tab.
    *   **Override**: If a rejected volunteer is verified manually, the admin can click **Override & Approve Volunteer** directly under the rejected tab.

---

## 5. Firebase Firestore Schema Design

Below are the exact schemas used in the Firestore database for the `profiles`, `products`, and `orders` collections:

### Profiles Collection (`profiles/{userId}`)
| Field Name | Type | Description |
| :--- | :--- | :--- |
| `id` | `string` | The Firebase Auth UID. |
| `phone` | `string` | Phone number linked to the account. |
| `full_name` | `string` | Full name of the user. |
| `role` | `string` | User access level: `"BUYER"`, `"SELLER"`, `"VOLUNTEER"`, or `"ADMIN"`. |
| `latitude` | `number` | User's coordinate for delivery distance estimation (default: `10.5276`). |
| `longitude` | `number` | User's coordinate for delivery distance estimation (default: `76.2144`). |
| `is_active` | `boolean` | *(Volunteers only)* Availability flag to accept delivery notifications. |
| `status` | `string` | *(Volunteers only)* Status of application: `"pending"`, `"approved"`, `"rejected"`, or `null`. |
| `availability`| `string` | *(Volunteers only)* Selects delivery shifts: `"full_time"` or `"part_time"`. |
| `ageConfirmed`| `boolean` | *(Volunteers only)* A boolean flag representing the 18+ policy confirmation. |
| `idDocUrl` | `string` | HTTPS download link to government ID document OR base64 fallback string. |
| `licenseDocUrl`| `string` | HTTPS download link to driving license document OR base64 fallback string. |
| `rejectionReason`| `string` | Explanation text set by the admin in case of rejection. |
| `submittedAt` | `string` | ISO 8601 representation of the submission timestamp. |

### Products Collection (`products/{productId}`)
| Field Name | Type | Description |
| :--- | :--- | :--- |
| `id` | `string` | Auto-generated Firestore document ID. |
| `seller_id` | `string` | Reference ID of the seller profile. |
| `seller_name` | `string` | Name of the seller offering this item. |
| `name` | `string` | Name of the product. |
| `description` | `string` | Details of the product (optional). |
| `price` | `number` | Item cost in Indian Rupees (INR). |
| `category` | `string` | Classification: `"FARM_FRESH"`, `"PALAHARANGAL"`, `"LOCAL_KADA"`, or `"HANDCRAFTED"`. |
| `image_url` | `string` | URL link to product thumbnail. |
| `is_in_stock` | `boolean` | Toggles availability status. |
| `latitude` | `number` | Latitudinal position of the seller. |
| `longitude` | `number` | Longitudinal position of the seller. |

### Orders Collection (`orders/{orderId}`)
| Field Name | Type | Description |
| :--- | :--- | :--- |
| `id` | `string` | Generated order ID identifier. |
| `buyer_id` | `string` | Reference ID of the buyer. |
| `buyer_name` | `string` | Name of the buyer receiving the order. |
| `seller_id` | `string` | Reference ID of the seller. |
| `seller_name` | `string` | Name of the selling store. |
| `status` | `string` | Progress: `"PENDING"`, `"ACCEPTED"`, `"READY"`, `"OUT_FOR_DELIVERY"`, `"COMPLETED"`, or `"CANCELLED"`. |
| `total_amount`| `number` | Cumulative order cost. |
| `delivery_address`| `string` | Target shipping location coordinates/text. |
| `otp` | `string` | 4-digit code generated for the buyer to authenticate delivery completion. |
| `created_at` | `string` | Date and time the order was placed. |
| `items` | `array` | A list of ordered items (includes: `product_name`, `quantity`, `unit_price`). |

---

## 6. Backend Security & Serverless Workflows

### Firestore Security Rules (`firestore.rules`)
Enforces secure document limits:
*   Allows authenticated users to read and write their own profile data.
*   Restricts role escalations (users cannot change their own `role` field).
*   Grants read access to Admins for reviewing applications.
*   Restricts Admin write operations to only modifying `status` and `rejectionReason` fields (via standard `.diff().affectedKeys()` checks), preventing administrative side-effects.

### Firebase Storage Security Rules (`storage.rules`)
Prevents public exposure of government IDs and driving licenses:
*   Users can only write and read their own uploaded files.
*   Admins are granted read permissions through cross-service Firestore lookups (`firestore.get(...)`).

### Pending-Review Alert (Cloud Function)
A Firestore trigger (`onDocumentUpdated("profiles/{userId}")`) checks for updates. When a volunteer application status transitions to `"pending"`, the function fires, logging the request and executing Slack webhook integrations for instant administrator notifications.
