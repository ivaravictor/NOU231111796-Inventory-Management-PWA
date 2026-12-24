"use strict";

// ==========================================
// GLOBAL AUTHENTICATION VARIABLES
// ==========================================

// Detect whether this page was opened through a staff invitation.
const invitationParams = new URLSearchParams(
    window.location.hash.substring(1)
);

let isStaffInvitation =
    invitationParams.get("type") === "invite";

// Authentication and application state.
let appInitialized = false;
let appInitializationPromise = null;
let appInitializationGeneration = null;
let authenticationUpdatePromise = Promise.resolve();

// Changes whenever the authenticated security context changes.
let authenticationGeneration = 0;

// Tracks the user currently being processed by the auth listener.
let activeAuthenticationUserId = null;

// Used to prevent stale asynchronous operations from updating the app.
function beginAuthenticationGeneration() {
    authenticationGeneration++;
    return authenticationGeneration;
}

function isAuthenticationGenerationCurrent(generation) {
    return generation === authenticationGeneration;
}

function assertAuthenticationGeneration(generation) {
    if (!isAuthenticationGenerationCurrent(generation)) {
        throw new Error(
            "This operation was cancelled because the authenticated account changed."
        );
    }
}

function isCurrentAuthenticationContext(
    generation,
    userId,
    storeId
) {
    return (
        isAuthenticationGenerationCurrent(generation) &&
        currentUserId === userId &&
        currentStoreId === storeId
    );
}

let currentStoreId = null;
let currentUserRole = null;
let currentUserId = null;

// ==========================================
// CENTRAL ROLE-BASED PERMISSION SYSTEM
// ==========================================

const ROLE_PERMISSIONS = {
    owner: [
        "view_inventory",
        "view_transactions",
        "view_sales_summary",
        "record_sale",
        "manage_inventory",
        "manage_backup",
        "manage_staff",
        "edit_products"
    ],

    manager: [
        "view_inventory",
        "view_transactions",
        "view_sales_summary",
        "record_sale",
        "manage_inventory"
    ],

    sales_staff: [
        "view_inventory",
        "view_transactions",
        "view_sales_summary",
        "record_sale"
    ]
};


// Check whether the current role has a permission.
function hasPermission(permission) {

    const permissions = ROLE_PERMISSIONS[currentUserRole];

    if (!Array.isArray(permissions)) {
        return false;
    }

    return permissions.includes(permission);
}


// Stop an action when the current role is not authorised.
function requirePermission(permission) {

    if (!hasPermission(permission)) {

        throw new Error(
            "Access denied. Your account does not have permission to perform this action."
        );
    }

    return true;
}
// ==========================================
// DOM HELPER
// ==========================================

function getElement(id) {
    return document.getElementById(id);
}


// ==========================================
// AUTHENTICATION
// ==========================================

// Sign in an existing user.
async function signInUser(email, password) {

    if (!email || !password) {
        throw new Error("Enter your email address and password.");
    }

    const { data, error } =
        await supabaseClient.auth.signInWithPassword({
            email: email.trim(),
            password: password
        });

    if (error) {
        throw error;
    }

    return data;
}


// Sign out the current user.
async function signOutUser() {

    // Immediately invalidate outstanding operations.
    const generation = beginAuthenticationGeneration();

    // Hide protected content immediately.
    const appContainer = getElement("appContainer");
    const loginScreen = getElement("loginScreen");
    const staffSection = getElement("staffManagementSection");

    if (appContainer) {
        appContainer.style.display = "none";
    }

    if (staffSection) {
        staffSection.style.display = "none";
    }

    // Close the previous store's local database.
    closeActiveDatabase();

    // Clear the previous account context.
    currentStoreId = null;
    currentUserRole = null;
    currentUserId = null;

    appInitialized = false;
    appInitializationPromise = null;
    appInitializationGeneration = null;

    try {

        const { error } =
            await supabaseClient.auth.signOut();

        if (error) {
            throw error;
        }

        console.log("User logged out successfully.");

    } catch (error) {

        // If logout failed, check whether a session still exists.
        const { data, error: sessionError } =
            await supabaseClient.auth.getSession();

        if (sessionError) {
            throw sessionError;
        }

        if (data.session) {

            // Restore the still-authenticated user's application.
            if (
                isAuthenticationGenerationCurrent(generation)
            ) {
                await updateAuthenticationScreen(
                    data.session,
                    generation
                );
            }

            throw error;
        }

        // No active session remains, so show the login screen.
        if (loginScreen) {
            loginScreen.style.display = "flex";
        }

        throw error;
    }
}


// ==========================================
// STORE MEMBERSHIP
// ==========================================

async function loadUserStoreMembership(userId, generation) {

    assertAuthenticationGeneration(generation);

    if (!userId) {
        throw new Error("Authenticated user ID is missing.");
    }

    // Clear previous account context before loading another user.
    currentStoreId = null;
    currentUserRole = null;
    currentUserId = null;

    const { data, error } = await supabaseClient
        .from("store_members")
        .select("store_id, role")
        .eq("user_id", userId);

    // Do not apply a response belonging to an older account.
    assertAuthenticationGeneration(generation);

    if (error) {
        console.error("Membership loading failed:", error);
        throw error;
    }

    if (!data || data.length === 0) {
        throw new Error(
            "This account has not been assigned to a store."
        );
    }

    if (data.length > 1) {
        throw new Error(
            "This account belongs to multiple stores. Administrator attention is required."
        );
    }

    const allowedRoles = [
        "owner",
        "manager",
        "sales_staff"
    ];

    const membership = data[0];

    if (!allowedRoles.includes(membership.role)) {
        throw new Error(
            "This account has an invalid store role. Please contact the administrator."
        );
    }

    if (!membership.store_id) {
        throw new Error(
            "The account's store information is incomplete."
        );
    }

    // Check again immediately before changing global state.
    assertAuthenticationGeneration(generation);

    currentStoreId = membership.store_id;
    currentUserRole = membership.role;
    currentUserId = userId;

    console.log("Store membership loaded:", {
        storeId: currentStoreId,
        role: currentUserRole
    });

    return membership;
}
// ==========================================
// STAFF DIRECTORY
// ==========================================

async function loadStoreMembers() {

    const staffList = getElement("staffList");

    if (!staffList) {
        console.error("Staff list HTML element was not found.");
        return;
    }

    if (
        currentUserRole !== "owner" ||
        !currentStoreId ||
        !currentUserId
    ) {
        staffList.textContent = "Access restricted.";
        return;
    }

    // Capture the account context before starting requests.
    const generation = authenticationGeneration;
    const requestedUserId = currentUserId;
    const requestedStoreId = currentStoreId;

    function verifyContext() {
        if (
            !isCurrentAuthenticationContext(
                generation,
                requestedUserId,
                requestedStoreId
            )
        ) {
            throw new Error(
                "Staff loading cancelled because the account changed."
            );
        }
    }

    staffList.textContent = "Loading store members...";

    try {

        const { data: members, error: membersError } =
            await supabaseClient
                .from("store_members")
                .select("user_id, role, created_at")
                .eq("store_id", requestedStoreId)
                .order("created_at", {
                    ascending: true
                });

        verifyContext();

        if (membersError) {
            throw membersError;
        }

        if (!members || members.length === 0) {
            staffList.textContent = "No store members found.";
            return;
        }

        const userIds = members.map(function(member) {
            return member.user_id;
        });

        const { data: profiles, error: profilesError } =
            await supabaseClient
                .from("profiles")
                .select("id, email")
                .in("id", userIds);

        verifyContext();

        if (profilesError) {
            throw profilesError;
        }

        const profileMap = new Map();

        (profiles || []).forEach(function(profile) {
            profileMap.set(profile.id, profile.email);
        });

        verifyContext();

        staffList.replaceChildren();

        members.forEach(function(member) {

            const email =
                profileMap.get(member.user_id) ||
                "Email unavailable";

            const row = document.createElement("div");
            row.className = "staff-member-row";

            const details = document.createElement("div");

            const emailElement =
                document.createElement("strong");

            emailElement.textContent = email;

            const roleElement =
                document.createElement("p");

            roleElement.textContent =
                member.role.replace("_", " ").toUpperCase();

            details.appendChild(emailElement);
            details.appendChild(roleElement);

            row.appendChild(details);
            staffList.appendChild(row);
        });

        console.log("Store members loaded successfully.");

    } catch (error) {

        // A stale operation must not overwrite the new account's UI.
        if (
            !isCurrentAuthenticationContext(
                generation,
                requestedUserId,
                requestedStoreId
            )
        ) {
            return;
        }

        console.error("Staff list loading failed:", error);

        staffList.textContent =
            "Unable to load store members: " +
            error.message;
    }
}
// ==========================================
// INITIAL LOCAL-TO-CLOUD INVENTORY MIGRATION
// ==========================================

const NOU231111796_MIGRATION_VERSION = 1;

/**
 * Generate a stable UUID for a local record.
 * The generated UUID is saved in IndexedDB before uploading.
 * This makes a retry use the same cloud ID.
 */
function generateCloudId() {
    if (!window.crypto || !window.crypto.randomUUID) {
        throw new Error(
            "Secure UUID generation is unavailable. " +
            "Open the application through HTTPS or localhost."
        );
    }

    return window.crypto.randomUUID();
}


/**
 * Save cloud IDs to existing IndexedDB records.
 * Existing numeric local IDs are preserved.
 */
async function prepareLocalCloudIds() {

    const products = await getAllProducts();
    const transactions = await getAllTransactions();

    const productCloudIds = new Map();

    return new Promise((resolve, reject) => {

        const transaction = db.transaction(
            ["products", "transactions"],
            "readwrite"
        );

        const productStore =
            transaction.objectStore("products");

        const transactionStore =
            transaction.objectStore("transactions");

        try {

            for (const product of products) {

                if (!product.cloudId) {
                    product.cloudId = generateCloudId();
                }

                productCloudIds.set(
                    product.id,
                    product.cloudId
                );

                productStore.put(product);
            }

            for (const item of transactions) {

                if (!item.cloudId) {
                    item.cloudId = generateCloudId();
                }

                const cloudProductId =
                    productCloudIds.get(item.productId);

                if (!cloudProductId) {
                    throw new Error(
                        "A transaction references a product " +
                        "that does not exist locally. " +
                        "Local product ID: " + item.productId
                    );
                }

                item.cloudProductId = cloudProductId;

                transactionStore.put(item);
            }

        } catch (error) {

            transaction.abort();
            reject(error);
            return;
        }

        transaction.oncomplete = () => resolve();

        transaction.onabort = () => {
            reject(
                transaction.error ||
                new Error("Unable to prepare local cloud IDs.")
            );
        };

        transaction.onerror = () => {
            reject(
                transaction.error ||
                new Error("Local cloud ID preparation failed.")
            );
        };
    });
}


/**
 * Read existing cloud record IDs for this store.
 *
 * Unexpected records cause migration to stop.
 * This protects inventory that may have been added
 * independently in Supabase.
 */
async function getExistingCloudIds(tableName) {

    const { data, error } = await supabaseClient
        .from(tableName)
        .select("id")
        .eq("store_id", currentStoreId);

    if (error) {
        throw error;
    }

    return new Set(
        (data || []).map(item => item.id)
    );
}


/**
 * Upload local inventory without overwriting existing cloud rows.
 *
 * Existing matching IDs are left untouched.
 * Missing records are inserted.
 * Unexpected cloud records stop the migration.
 */
async function migrateLocalInventoryToCloud() {

    if (currentUserRole !== "owner") {
        console.log(
            "Initial inventory migration skipped: user is not the owner."
        );
        return;
    }

    if (!currentUserId || !currentStoreId || !db) {
        throw new Error(
            "User, store or local database information is unavailable."
        );
    }

    const products = await getAllProducts();
    const transactions = await getAllTransactions();

    if (products.length === 0 && transactions.length === 0) {

        console.log(
            "No local inventory records are available for migration."
        );

        return;
    }

    // Persist stable UUIDs locally before any cloud upload.
    await prepareLocalCloudIds();

    // Reload records with their saved cloud IDs.
    const preparedProducts = await getAllProducts();
    const preparedTransactions = await getAllTransactions();

    const expectedProductIds = new Set(
        preparedProducts.map(product => product.cloudId)
    );

    const expectedTransactionIds = new Set(
        preparedTransactions.map(item => item.cloudId)
    );

    // Check existing cloud records.
    const existingProductIds =
        await getExistingCloudIds("products");

    const existingTransactionIds =
        await getExistingCloudIds("inventory_transactions");

    // Stop if the cloud contains records not represented locally.
    for (const id of existingProductIds) {

        if (!expectedProductIds.has(id)) {
            throw new Error(
                "Migration stopped: Supabase contains a product " +
                "that is not present in the local inventory. " +
                "No cloud records were overwritten."
            );
        }
    }

    for (const id of existingTransactionIds) {

        if (!expectedTransactionIds.has(id)) {
            throw new Error(
                "Migration stopped: Supabase contains a transaction " +
                "that is not present in the local backup. " +
                "No cloud records were overwritten."
            );
        }
    }

    // Prepare products that are missing from Supabase.
    const productsToUpload = preparedProducts
        .filter(product => !existingProductIds.has(product.cloudId))
        .map(product => ({

            id: product.cloudId,
            user_id: currentUserId,
            store_id: currentStoreId,

            name: product.name,
            category: product.category,
            quantity: product.quantity,
            selling_price: product.sellingPrice,

            created_at: product.createdAt,
            updated_at:
                product.updatedAt || product.createdAt
        }));

    // Upload products first.
    if (productsToUpload.length > 0) {

        const { error } = await supabaseClient
            .from("products")
            .upsert(
                productsToUpload,
                {
                    onConflict: "id",
                    ignoreDuplicates: true
                }
            );

        if (error) {
            throw error;
        }
    }

    // Verify that every local product now exists in the cloud.
    const verifiedProductIds =
        await getExistingCloudIds("products");

    for (const id of expectedProductIds) {

        if (!verifiedProductIds.has(id)) {
            throw new Error(
                "Product migration verification failed. " +
                "A product is missing from Supabase."
            );
        }
    }

    // Prepare transactions that are missing from Supabase.
    const transactionsToUpload = preparedTransactions
        .filter(item => !existingTransactionIds.has(item.cloudId))
        .map(item => ({

            id: item.cloudId,
            user_id: currentUserId,
            store_id: currentStoreId,

            product_id: item.cloudProductId,
            product_name: item.productName,

            type: item.type,
            quantity: item.quantity,

            unit_price:
                item.unitPrice ?? null,

            total_amount:
                item.totalAmount ?? null,

            note: item.note || null,
            created_at: item.createdAt
        }));

    // Upload transaction history after products.
    if (transactionsToUpload.length > 0) {

        const { error } = await supabaseClient
            .from("inventory_transactions")
            .upsert(
                transactionsToUpload,
                {
                    onConflict: "id",
                    ignoreDuplicates: true
                }
            );

        if (error) {
            throw error;
        }
    }

    // Verify transaction migration.
    const verifiedTransactionIds =
        await getExistingCloudIds("inventory_transactions");

    for (const id of expectedTransactionIds) {

        if (!verifiedTransactionIds.has(id)) {
            throw new Error(
                "Transaction migration verification failed. " +
                "A transaction is missing from Supabase."
            );
        }
    }

    console.log("Initial inventory migration completed.", {
        products: preparedProducts.length,
        transactions: preparedTransactions.length,
        storeId: currentStoreId
    });
}
// ==========================================
// APPLICATION INITIALIZATION
// ==========================================

async function initializeAuthenticatedApplication(generation) {

    assertAuthenticationGeneration(generation);

    const requestedUserId = currentUserId;
    const requestedStoreId = currentStoreId;

    if (!requestedUserId || !requestedStoreId) {
        throw new Error(
            "Store or user information is unavailable."
        );
    }

    // Reuse an existing initialisation only when it belongs
    // to the same authentication generation.
    if (
        appInitialized &&
        appInitializationGeneration === generation
    ) {
        return;
    }

    if (
        appInitializationPromise &&
        appInitializationGeneration === generation
    ) {
        return appInitializationPromise;
    }

    appInitialized = false;
    appInitializationGeneration = generation;

    const initializationPromise = (async function() {

        function verifyContext() {
            if (
                !isCurrentAuthenticationContext(
                    generation,
                    requestedUserId,
                    requestedStoreId
                )
            ) {
                throw new Error(
                    "Application initialisation cancelled because the account changed."
                );
            }
        }

        // 1. Open the database belonging to this store.
        await initializeApp(requestedStoreId);

        verifyContext();

        // 2. Download products for this store.
        const { data: cloudProducts, error: productError } =
            await supabaseClient
                .from("products")
                .select("*")
                .eq("store_id", requestedStoreId);

        verifyContext();

        if (productError) {
            throw productError;
        }

        // 3. Download transactions for this store.
        const { data: cloudTransactions, error: transactionError } =
            await supabaseClient
                .from("inventory_transactions")
                .select("*")
                .eq("store_id", requestedStoreId);

        verifyContext();

        if (transactionError) {
            throw transactionError;
        }

        // 4. Read local records.
        const localProducts = await getAllProducts();

        verifyContext();

        const localTransactions = await getAllTransactions();

        verifyContext();

        // 5. Build cloud ID maps.
        const localProductMap = new Map(
            localProducts
                .filter(product => product.cloudId)
                .map(product => [product.cloudId, product])
        );

        const localTransactionMap = new Map(
            localTransactions
                .filter(item => item.cloudId)
                .map(item => [item.cloudId, item])
        );

        // 6. Synchronise only while the original context is valid.
        await synchronizeCloudInventory(
            cloudProducts || [],
            cloudTransactions || [],
            localProductMap,
            localTransactionMap
        );

        verifyContext();

        // 7. Recover pending uploads.
        const recoveryResult =
            await recoverPendingCloudUploads();

        verifyContext();

        console.log(
            "Inventory recovery summary:",
            recoveryResult
        );

        // 8. Mark initialisation complete.
        appInitialized = true;
        appInitializationGeneration = generation;

    })();

    appInitializationPromise = initializationPromise;

    try {

        await initializationPromise;

    } catch (error) {

        if (isAuthenticationGenerationCurrent(generation)) {
            appInitialized = false;
            appInitializationGeneration = null;
        }

        throw error;

    } finally {

        // Do not clear a newer account's initialisation promise.
        if (appInitializationPromise === initializationPromise) {
            appInitializationPromise = null;
        }
    }
}

// ==========================================
// AUTHENTICATION SCREEN
// ==========================================

async function updateAuthenticationScreen(session, generation) {

    if (generation === undefined) {
        generation = authenticationGeneration;
    }

    assertAuthenticationGeneration(generation);

    const loginScreen = getElement("loginScreen");
    const appContainer = getElement("appContainer");
    const loginMessage = getElement("loginMessage");
    const passwordSetupScreen =
        getElement("passwordSetupScreen");

    const staffSection =
        getElement("staffManagementSection");

    if (
        !loginScreen ||
        !appContainer ||
        !loginMessage
    ) {
        throw new Error(
            "Required authentication HTML elements are missing."
        );
    }

    // ======================================
    // LOGGED-IN USER
    // ======================================

    if (session && session.user) {

        const requestedUserId = session.user.id;

        loginScreen.style.display = "none";
        appContainer.style.display = "none";

        // Handle staff invitation password setup.
        if (isStaffInvitation) {

            if (passwordSetupScreen) {
                passwordSetupScreen.style.display = "flex";
            }

            return;
        }

        if (passwordSetupScreen) {
            passwordSetupScreen.style.display = "none";
        }

        const loggedInUser = getElement("loggedInUser");

        if (loggedInUser) {
            loggedInUser.textContent =
                session.user.email || "";
        }

        try {

            await loadUserStoreMembership(
                requestedUserId,
                generation
            );

            assertAuthenticationGeneration(generation);

            await initializeAuthenticatedApplication(
                generation
            );

            assertAuthenticationGeneration(generation);

            const canManageInventory =
                hasPermission("manage_inventory");

            const canManageBackup =
                hasPermission("manage_backup");

            const productForm =
                getElement("productForm");

            const stockMovementForm =
                getElement("stockMovementForm");

            const backupButton =
                getElement("backupButton");

            if (productForm) {

                const productSection =
                    productForm.closest("section");

                if (productSection) {
                    productSection.hidden = !canManageInventory;
                }
            }

            if (stockMovementForm) {

                const movementSection =
                    stockMovementForm.closest("section");

                if (movementSection) {
                    movementSection.hidden = !canManageInventory;
                }
            }

            if (backupButton) {

                const backupSection =
                    backupButton.closest("section");

                if (backupSection) {
                    backupSection.hidden = !canManageBackup;
                }
            }

            // Verify again before showing protected content.
            assertAuthenticationGeneration(generation);

            appContainer.style.display = "block";

            if (staffSection) {

                staffSection.style.display =
                    currentUserRole === "owner"
                        ? "block"
                        : "none";
            }

            if (currentUserRole === "owner") {

                await loadStoreMembers();

                assertAuthenticationGeneration(generation);
            }

            console.log("User authenticated successfully.");

            console.log("Current role:", currentUserRole);

        } catch (error) {

            // An older authentication operation must not
            // reset the newer user's application state.
            if (!isAuthenticationGenerationCurrent(generation)) {
                console.log(
                    "Ignoring stale authentication operation."
                );
                return;
            }

            console.error(
                "Authentication setup failed:",
                error
            );

            closeActiveDatabase();

            currentStoreId = null;
            currentUserRole = null;
            currentUserId = null;

            appInitialized = false;
            appInitializationPromise = null;
            appInitializationGeneration = null;

            appContainer.style.display = "none";
            loginScreen.style.display = "flex";

            if (staffSection) {
                staffSection.style.display = "none";
            }

            loginMessage.textContent =
                error.message ||
                "Unable to load your store account.";
        }

        return;
    }

    // ======================================
    // LOGGED-OUT USER
    // ======================================

    assertAuthenticationGeneration(generation);

    loginScreen.style.display = "flex";
    appContainer.style.display = "none";

    if (passwordSetupScreen) {
        passwordSetupScreen.style.display = "none";
    }

    if (staffSection) {
        staffSection.style.display = "none";
    }

    closeActiveDatabase();

    currentStoreId = null;
    currentUserRole = null;
    currentUserId = null;

    appInitialized = false;
    appInitializationPromise = null;
    appInitializationGeneration = null;

    loginMessage.textContent = "";

    const loginForm = getElement("loginForm");

    if (loginForm) {
        loginForm.reset();
    }
}

// ==========================================
// LOGIN FORM
// ==========================================

const loginForm = getElement("loginForm");

if (loginForm) {

    loginForm.addEventListener(
        "submit",
        async function(event) {

            event.preventDefault();

            const email =
                getElement("loginEmail").value;

            const password =
                getElement("loginPassword").value;

            const loginButton =
                getElement("loginButton");

            const loginMessage =
                getElement("loginMessage");

            loginButton.disabled = true;
            loginButton.textContent = "Signing in...";

            loginMessage.textContent = "";

            try {

                await signInUser(email, password);

                loginMessage.textContent =
                    "Login successful. Loading your account...";

            } catch (error) {

                console.error("Login failed:", error);

                loginMessage.textContent =
                    error.message ||
                    "Unable to sign in. Check your credentials.";

            } finally {

                loginButton.disabled = false;
                loginButton.textContent = "Sign In";
            }
        }
    );

} else {

    console.error("Login form was not found.");
}


// ==========================================
// LOGOUT BUTTON
// ==========================================

const logoutButton = getElement("logoutButton");

if (logoutButton) {

    logoutButton.addEventListener(
        "click",
        async function() {

            logoutButton.disabled = true;

            try {

                await signOutUser();

                console.log("User logged out successfully.");

            } catch (error) {

                console.error("Logout failed:", error);

                alert(
                    "Unable to log out. Please try again."
                );

            } finally {

                logoutButton.disabled = false;
            }
        }
    );
}


// ==========================================
// AUTHENTICATION STATE LISTENER
// ==========================================

supabaseClient.auth.onAuthStateChange(
    function(event, session) {

        console.log(
            "Authentication event:",
            event
        );

        // Token refresh does not represent a change of user
        // or store. Do not restart application initialisation.
        if (event === "TOKEN_REFRESHED") {
            return;
        }

        const nextUserId =
            session && session.user
                ? session.user.id
                : null;

        // Ignore duplicate events for the same user,
        // except INITIAL_SESSION which must initialise the app.
       const isSameUser =
    nextUserId === activeAuthenticationUserId;

            const shouldProcessEvent =
            event === "INITIAL_SESSION" ||
            event === "SIGNED_IN" ||
            event === "SIGNED_OUT" ||
            event === "PASSWORD_RECOVERY" ||
            !isSameUser;

            if (!shouldProcessEvent) {
                return;
            }

        activeAuthenticationUserId = nextUserId;

        // Immediately invalidate older asynchronous work.
        const generation =
            beginAuthenticationGeneration();

        // Clear previous account state immediately.
        if (
            currentUserId &&
            currentUserId !== nextUserId
        ) {
            closeActiveDatabase();

            currentStoreId = null;
            currentUserRole = null;
            currentUserId = null;

            appInitialized = false;
            appInitializationPromise = null;
            appInitializationGeneration = null;
        }

        setTimeout(function() {

            authenticationUpdatePromise =
                authenticationUpdatePromise
                    .catch(function(error) {

                        console.error(
                            "Previous authentication update failed:",
                            error
                        );

                    })
                    .then(function() {

                        // Ignore queued events that are no longer current.
                        if (
                            !isAuthenticationGenerationCurrent(
                                generation
                            )
                        ) {
                            return;
                        }

                        return updateAuthenticationScreen(
                            session,
                            generation
                        );

                    })
                    .catch(function(error) {

                        if (
                            !isAuthenticationGenerationCurrent(
                                generation
                            )
                        ) {
                            return;
                        }

                        console.error(
                            "Authentication screen update failed:",
                            error
                        );

                    });

        }, 0);
    }
);

// ==========================================
// CREATE NOU231111796 STORE
// ==========================================

// This function is retained for administrative use.
// DO NOT execute it again because the Nou231111796 store
// has already been created.

async function createNou231111796Store() {

    const { data, error } =
        await supabaseClient.rpc(
            "create_store",
            {
                p_store_name: "Nou231111796 Accessories"
            }
        );

    if (error) {

        console.error(
            "Store creation failed:",
            error.message
        );

        alert(
            "Store creation failed: " + error.message
        );

        return;
    }

    console.log(
        "Store created successfully:",
        data
    );

    alert(
        "Nou231111796 store created successfully!"
    );
}


// ==========================================
// STAFF INVITATION
// ==========================================

const staffInviteForm =
    getElement("staffInviteForm");

if (staffInviteForm) {

    staffInviteForm.addEventListener(
        "submit",
        async function(event) {

            event.preventDefault();

                    if (
            currentUserRole !== "owner" ||
            !currentUserId ||
            !currentStoreId
        ) {
            alert(
                "Only an authenticated store owner can invite staff."
            );

            return;
        }

        // Capture the authenticated context before the request.
        const inviteGeneration = authenticationGeneration;
        const inviteUserId = currentUserId;
        const inviteStoreId = currentStoreId;

            const email =
                getElement("staffEmail").value
                    .trim()
                    .toLowerCase();

            const role =
                getElement("staffRole").value;

            const inviteButton =
                getElement("inviteStaffButton");

            const inviteMessage =
                getElement("staffInviteMessage");

            if (!email || !role) {

                inviteMessage.textContent =
                    "Enter an email address and select a staff role.";

                return;
            }

            if (
                role !== "manager" &&
                role !== "sales_staff"
            ) {

                inviteMessage.textContent =
                    "Invalid staff role selected.";

                return;
            }

            inviteButton.disabled = true;

            inviteButton.textContent =
                "Sending invitation...";

            inviteMessage.textContent = "";

            try {

               const { data, error } =
  await supabaseClient.functions.invoke(
    "invite-staff",
    {
      body: {
        email: email,
        role: role
      }
    }
  );

if (error) {
  console.error("Supabase Edge Function error:", {
    name: error.name,
    message: error.message,
    context: error.context
  });

  throw new Error(
    `Edge Function error: ${error.message}`
  );
}

console.log("Staff invitation response:", data);

if (!data || data.success !== true) {
  throw new Error(
    data?.message || "Staff invitation failed for an unknown reason."
  );
}

        // Do not apply an invitation response to a different account.
        if (
            !isCurrentAuthenticationContext(
                inviteGeneration,
                inviteUserId,
                inviteStoreId
            )
        ) {
            console.log(
                "Ignoring staff invitation response from an earlier account."
            );

            return;
        }

        if (error) {
            throw error;
        }

                if (!data || !data.success) {

                    let errorMessage =
                        "Unable to send staff invitation.";

                    if (data && data.error) {
                        errorMessage = data.error;
                    }

                    throw new Error(errorMessage);
                }

                inviteMessage.textContent =
                    "Invitation sent successfully to " +
                    email;

                staffInviteForm.reset();

                console.log(
                    "Staff invitation result:",
                    data
                );

            } catch (error) {

                console.error(
                    "Staff invitation error:",
                    error
                );

                inviteMessage.textContent =
                    error.message ||
                    "Staff invitation failed.";

            } finally {

                inviteButton.disabled = false;

                inviteButton.textContent =
                    "Send Invitation";
            }
        }
    );
}


// ==========================================
// STAFF PASSWORD SETUP
// ==========================================

const passwordSetupForm =
    getElement("passwordSetupForm");

if (passwordSetupForm) {

    passwordSetupForm.addEventListener(
        "submit",
        async function(event) {

            event.preventDefault();

            const passwordInput =
                getElement("newPassword");

            const confirmInput =
                getElement("confirmPassword");

            const message =
                getElement("passwordSetupMessage");

            const button =
                getElement("savePasswordButton");

            if (
                !passwordInput ||
                !confirmInput ||
                !message ||
                !button
            ) {
                console.error(
                    "Password setup form is missing required elements."
                );
                return;
            }

            const newPassword = passwordInput.value;
            const confirmPassword = confirmInput.value;

            message.textContent = "";

            if (newPassword.length < 8) {

                message.textContent =
                    "Password must contain at least 8 characters.";

                return;
            }

            if (newPassword !== confirmPassword) {

                message.textContent =
                    "The passwords do not match.";

                return;
            }

            button.disabled = true;
            button.textContent = "Saving password...";

            try {

                const { error } =
                    await supabaseClient.auth.updateUser({
                        password: newPassword
                    });

                if (error) {
                    throw error;
                }

                const { data, error: sessionError } =
                    await supabaseClient.auth.getSession();

                if (sessionError) {
                    throw sessionError;
                }

                if (!data.session) {
                    throw new Error(
                        "Password was created, but your session could not be retrieved. Please sign in."
                    );
                }

                // End invitation setup mode.
                isStaffInvitation = false;

                passwordSetupForm.reset();

                // Remove invitation tokens from the URL.
                window.history.replaceState(
                    {},
                    document.title,
                    window.location.pathname +
                    window.location.search
                );

                message.textContent =
                    "Password created successfully. Loading your account...";

            console.log(
                "Password created successfully. Authentication listener will initialise the account."
            );

            } catch (error) {

                console.error(
                    "Password setup failed:",
                    error
                );

                message.textContent =
                    error.message ||
                    "Unable to create your password.";

            } finally {

                button.disabled = false;
                button.textContent = "Create Password";
            }
        }
    );
}