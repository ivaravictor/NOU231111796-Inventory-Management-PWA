"use strict";


// =============================================
// NOU231111796 INVENTORY MANAGEMENT SYSTEM
// IndexedDB version 3
// Prepared for Supabase synchronization
// =============================================

const DB_BASE_NAME = "Nou231111796InventoryDB";
const DB_VERSION = 3;
const LOW_STOCK_THRESHOLD = 2;

let db = null;
let activeDatabaseName = null;
let currentProducts = [];


const $ = (id) => document.getElementById(id);

const productForm = $("productForm");
const stockMovementForm = $("stockMovementForm");
const inventoryTable = $("inventoryTable");
const transactionTable = $("transactionTable");
const inventorySearch = $("inventorySearch");
const salesForm = $("salesForm");
// =============================================
// 1. GENERAL HELPERS
// =============================================

function generateCloudId() {
    if (typeof crypto !== "undefined" &&
        typeof crypto.randomUUID === "function") {
        return crypto.randomUUID();
    }

    throw new Error(
        "This browser cannot generate secure cloud IDs. " +
        "Use a supported modern browser over HTTPS."
    );
}

function getCloudProductId(product) {
    if (!product.cloudId) {
        throw new Error(
            "This product has no cloud ID. Synchronization preparation is required."
        );
    }

    return product.cloudId;
}

function formatCurrency(amount) {
    const value = Number(amount);

    if (!Number.isFinite(value)) {
        return "₦0.00";
    }

    return new Intl.NumberFormat("en-NG", {
        style: "currency",
        currency: "NGN",
        maximumFractionDigits: 2
    }).format(value);
}

function formatDate(value) {
    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
        return "Unknown date";
    }

    return date.toLocaleString("en-NG");
}

function appendCell(row, value) {
    const cell = document.createElement("td");
    cell.textContent = String(value ?? "");
    row.appendChild(cell);
    return cell;
}

function validatePositiveInteger(value, message) {
    if (!Number.isSafeInteger(value) || value < 1) {
        throw new Error(message);
    }
}

function validateMoney(value, message) {
    if (!Number.isFinite(value) || value < 0) {
        throw new Error(message);
    }
}

// =============================================
// 2. DATABASE INITIALIZATION
// Store-isolated connection management
// =============================================

let databaseGeneration = 0;
let databaseOpenPromise = null;

function openDatabase(storeId) {
    if (!storeId || typeof storeId !== "string") {
        return Promise.reject(
            new Error("A valid store ID is required.")
        );
    }

    const databaseName = `${DB_BASE_NAME}_${storeId}`;
    const requestGeneration = databaseGeneration;

    if (
        db &&
        activeDatabaseName === databaseName &&
        db.name === databaseName
    ) {
        return Promise.resolve(db);
    }

    return new Promise((resolve, reject) => {
        const request = indexedDB.open(databaseName, DB_VERSION);

        request.onupgradeneeded = (event) => {
            const database = event.target.result;

            if (!database.objectStoreNames.contains("products")) {
                database.createObjectStore("products", {
                    keyPath: "id",
                    autoIncrement: true
                });
            }

            if (!database.objectStoreNames.contains("transactions")) {
                const store = database.createObjectStore("transactions", {
                    keyPath: "id",
                    autoIncrement: true
                });

                store.createIndex("productId", "productId", {
                    unique: false
                });

                store.createIndex("createdAt", "createdAt", {
                    unique: false
                });
            }
        };

        request.onsuccess = (event) => {
            const database = event.target.result;

            database.onversionchange = () => {
                database.close();

                if (db === database) {
                    db = null;
                    activeDatabaseName = null;
                    currentProducts = [];
                }

                alert(
                    "The inventory database was updated. Please refresh the application."
                );
            };

            database.onclose = () => {
                if (db === database) {
                    db = null;
                    activeDatabaseName = null;
                    currentProducts = [];
                }
            };

            // Reject outdated database-opening requests.
            if (requestGeneration !== databaseGeneration) {
                database.close();

                reject(
                    new Error(
                        "Database opening was cancelled because the session changed."
                    )
                );

                return;
            }

            // Confirm that the connection belongs to the requested store.
            if (database.name !== databaseName) {
                database.close();

                reject(
                    new Error("Database identity verification failed.")
                );

                return;
            }

            // Close a previously active connection if necessary.
            if (db && db !== database) {
                db.close();
            }

            db = database;
            activeDatabaseName = databaseName;

            resolve(database);
        };

        request.onerror = () => {
            reject(
                request.error ||
                new Error("Unable to open the store inventory database.")
            );
        };

        request.onblocked = () => {
            console.warn(
                "Database opening is blocked. Close other application tabs and try again."
            );
        };
    });
}

function closeActiveDatabase() {
    // Invalidate all database-opening requests already in progress.
    databaseGeneration++;

    // Clear active application state immediately.
    const previousDatabase = db;

    db = null;
    activeDatabaseName = null;
    currentProducts = [];
    databaseOpenPromise = null;

    // Close the previous connection.
    if (previousDatabase) {
        previousDatabase.close();
    }
}

// Return only the database belonging to the authenticated store.
function getActiveDatabase(expectedStoreId) {
    if (!expectedStoreId || !db || !activeDatabaseName) {
        throw new Error("The active store database is unavailable.");
    }

    const expectedDatabaseName =
        `${DB_BASE_NAME}_${expectedStoreId}`;

    if (
        activeDatabaseName !== expectedDatabaseName ||
        db.name !== expectedDatabaseName
    ) {
        throw new Error(
            "Store database mismatch. Operation cancelled."
        );
    }

    return db;
}


// =============================================
// 3. GENERAL DATABASE TRANSACTION HELPER
// =============================================

function runTransaction(storeNames, mode, operation) {
    return new Promise((resolve, reject) => {
        let transaction;
        let result;
        let failure = null;

        try {
            // Capture the database connection for this operation.
            const database = getActiveDatabase(currentStoreId);

            transaction = database.transaction(storeNames, mode);

            transaction.oncomplete = () => {
                resolve(result);
            };

            transaction.onabort = () => {
                reject(
                    failure ||
                    transaction.error ||
                    new Error("Database transaction aborted.")
                );
            };

            transaction.onerror = () => {
                failure = failure || transaction.error;
            };

            result = operation(transaction);

        } catch (error) {
            failure = error;

            if (transaction) {
                try {
                    transaction.abort();
                } catch (_) {
                    reject(error);
                }
            } else {
                reject(error);
            }
        }
    });
}

// =============================================
// 4. DATABASE READ OPERATIONS
// =============================================

async function getAllProducts() {
    return new Promise((resolve, reject) => {
        if (!db) {
            reject(new Error("Database is not initialized."));
            return;
        }

        const transaction = db.transaction("products", "readonly");
        const request = transaction.objectStore("products").getAll();

        request.onsuccess = () => resolve(request.result);

        request.onerror = () => {
            reject(request.error);
        };
    });
}

async function getAllTransactions() {
    return new Promise((resolve, reject) => {
        if (!db) {
            reject(new Error("Database is not initialized."));
            return;
        }

        const transaction = db.transaction("transactions", "readonly");
        const request = transaction.objectStore("transactions").getAll();

        request.onsuccess = () => resolve(request.result);

        request.onerror = () => {
            reject(request.error);
        };
    });
}
// =============================================
// CLOUD SYNCHRONIZATION HELPERS
// =============================================

async function updateLocalTransactionSyncStatus(cloudId, status) {
    return runTransaction("transactions", "readwrite", (transaction) => {
        const store = transaction.objectStore("transactions");
        const request = store.getAll();

        request.onsuccess = () => {
            const item = request.result.find(
                record => record.cloudId === cloudId
            );

            if (!item) return;

            item.syncStatus = status;
            store.put(item);
        };
    });
}

// =============================================
// LOCAL PRODUCT SYNC STATUS
// =============================================
async function updateLocalProductSyncStatus(productId, status) {
    return runTransaction("products", "readwrite", (transaction) => {
        const store = transaction.objectStore("products");
        const request = store.get(productId);

        request.onsuccess = () => {
            const product = request.result;

            if (!product) return;

            product.syncStatus = status;
            store.put(product);
        };
    });
}

function validateCloudConnection() {
    if (
        typeof supabaseClient === "undefined" ||
        !supabaseClient
    ) {
        throw new Error("Supabase connection is unavailable.");
    }

    if (!currentUserId || !currentStoreId) {
        throw new Error("User or store information is unavailable.");
    }
}


// =============================================
// 5. CLOUD-TO-DEVICE INVENTORY SYNCHRONIZATION
// =============================================

async function synchronizeCloudInventory(
    cloudProducts = [],
    cloudTransactions = [],
    localProductMap = new Map(),
    localTransactionMap = new Map()
) {
    const productsToSave = [];
    const productsToUpdate = [];
    const productIdMap = new Map();

    (cloudProducts || []).forEach((cloudProduct) => {
        const localProduct = localProductMap.get(cloudProduct.id);

        if (!localProduct) {
            productsToSave.push({
                name: cloudProduct.name,
                category: cloudProduct.category,
                quantity: cloudProduct.quantity,
                sellingPrice: cloudProduct.selling_price,
                cloudId: cloudProduct.id,
                createdAt: cloudProduct.created_at,
                updatedAt: cloudProduct.updated_at,
                syncStatus: "synced"
            });

            return;
        }

        if (localProduct.syncStatus === "pending") {
            return;
        }

        productsToUpdate.push({
            ...localProduct,
            name: cloudProduct.name,
            category: cloudProduct.category,
            quantity: cloudProduct.quantity,
            sellingPrice: cloudProduct.selling_price,
            cloudId: cloudProduct.id,
            createdAt: cloudProduct.created_at,
            updatedAt: cloudProduct.updated_at,
            syncStatus: "synced"
        });
    });

    await runTransaction("products", "readwrite", function (transaction) {
        const store = transaction.objectStore("products");

        productsToSave.forEach((product) => {
            store.add(product);
        });

        productsToUpdate.forEach((product) => {
            store.put(product);
        });
    });

    const updatedLocalProducts = await getAllProducts();

   updatedLocalProducts.forEach(product => {
    if (product.cloudId) {
        productIdMap.set(product.cloudId, product.id);
    }
});

    const transactionsToSave = (cloudTransactions || [])
        .map((item) => {
            const localProductId = productIdMap.get(item.product_id);

            if (!localProductId) {
                console.warn(
                    "Transaction skipped: matching local product not found.",
                    item.id
                );
                return null;
            }

            const existing = localTransactionMap.get(item.id);

            const localTransaction = {
                ...(existing || {}),
                cloudId: item.id,
                cloudProductId: item.product_id,
                productId: localProductId,
                productName: item.product_name,
                type: item.type,
                quantity: item.quantity,
                unitPrice: item.unit_price,
                totalAmount: item.total_amount,
                note: item.note,
                createdAt: item.created_at,
                syncStatus: "synced"
            };

            if (existing) {
                localTransaction.id = existing.id;
            }

            return localTransaction;
        })
        .filter(Boolean);

    await runTransaction("transactions", "readwrite", function (transaction) {
        const store = transaction.objectStore("transactions");

        transactionsToSave.forEach((item) => {
            store.put(item);
        });
    });

    await renderInventory();

    console.log("Cloud synchronization completed.", {
        productsDownloaded: productsToSave.length,
        productsUpdated: productsToUpdate.length,
        transactionsDownloaded: transactionsToSave.length
    });

    return {
        products: productsToSave.length,
        productsUpdated: productsToUpdate.length,
        transactions: transactionsToSave.length
    };
}
// =============================================
// AUTOMATIC CLOUD RECOVERY
// =============================================

// This transaction was confirmed as an accidental test.
// Never upload it to Supabase.
const IGNORED_TRANSACTION_IDS = new Set([
    "9b5f10d6-7ab9-42c4-a5d9-63fea1ef83c5",
    "aa88f08b-0231-4daf-82ef-e473bf47f3fe"
]);

let inventoryRecoveryPromise = null;

async function recoverPendingCloudUploads() {
    validateCloudConnection();

    // Prevent two recovery processes from running simultaneously.
    if (inventoryRecoveryPromise) {
        return inventoryRecoveryPromise;
    }

    inventoryRecoveryPromise = (async function () {
        const result = {
            productsRecovered: 0,
            transactionsRecovered: 0,
            alreadySynced: 0,
            ignored: 0,
            skipped: 0,
            failed: 0
        };

        // 1. Read existing local records.
        let products = await getAllProducts();
        let transactions = await getAllTransactions();

        // 2. Permanently exclude the accidental test from retries.
        for (const item of transactions) {
            if (IGNORED_TRANSACTION_IDS.has(item.cloudId)) {
                if (item.syncStatus !== "ignored") {
                    await updateLocalTransactionSyncStatus(
                        item.cloudId,
                        "ignored"
                    );
                }

                result.ignored++;
            }
        }

        // 3. Recover products that are explicitly pending.
        // This handles new product registrations and their
        // associated opening-stock transaction.
        const pendingProducts = products.filter(
            product =>
                product.syncStatus === "pending" &&
                product.cloudId
        );

        for (const product of pendingProducts) {
            try {
                await uploadProductToCloud(product.id);
                result.productsRecovered++;
            } catch (error) {
                result.failed++;

                console.error(
                    "Product recovery failed:",
                    product.name,
                    error
                );
            }
        }

        // 4. Reload transactions because product recovery may
        // have synchronised opening stock.
        transactions = await getAllTransactions();

        const pendingTransactions = transactions.filter(
            item =>
                item.syncStatus === "pending" &&
                item.cloudId &&
                !IGNORED_TRANSACTION_IDS.has(item.cloudId)
        );

        if (pendingTransactions.length === 0) {
            console.log("Cloud recovery completed.", result);
            return result;
        }

        // 5. Check which pending transaction IDs already exist
        // in this store's Supabase transaction history.
        const pendingIds = pendingTransactions.map(
            item => item.cloudId
        );

        const { data: existingCloudTransactions, error } =
            await supabaseClient
                .from("inventory_transactions")
                .select("id")
                .eq("store_id", currentStoreId)
                .in("id", pendingIds);

        if (error) {
            throw error;
        }

        const existingCloudIds = new Set(
            (existingCloudTransactions || []).map(
                item => item.id
            )
        );

        // 6. Recover only transactions that are genuinely absent
        // from Supabase.
        for (const item of pendingTransactions) {
            try {
                if (existingCloudIds.has(item.cloudId)) {
                    await updateLocalTransactionSyncStatus(
                        item.cloudId,
                        "synced"
                    );

                    result.alreadySynced++;
                    continue;
                }

                // Do not upload transactions whose product
                // cannot be matched to a cloud product.
                if (!item.cloudProductId) {
                    result.skipped++;
                    console.warn(
                        "Recovery skipped: missing cloud product ID.",
                        item
                    );
                    continue;
                }

                const localProducts = await getAllProducts();

                const localProduct = localProducts.find(
                    product => product.id === item.productId
                );

                if (
                    !localProduct ||
                    localProduct.cloudId !== item.cloudProductId
                ) {
                    result.skipped++;
                    console.warn(
                        "Recovery skipped: product identity could not be verified.",
                        item
                    );
                    continue;
                }

                // Recover only supported pending transaction types.
                if (item.type === "SALE") {
                    if (
                        !Number.isFinite(Number(item.unitPrice)) ||
                        !Number.isFinite(Number(item.totalAmount))
                    ) {
                        throw new Error(
                            "Sale is missing valid price information."
                        );
                    }

                    await uploadSaleToCloud(item);

                } else if (
                    item.type === "Stock_In" ||
                    item.type === "Stock_Out"
                ) {
                    await uploadStockMovementToCloud(item);

                } else {
                    // Opening stock is handled by product recovery.
                    // Do not blindly replay an unrelated opening-stock
                    // transaction.
                    result.skipped++;

                    console.warn(
                        "Recovery skipped: unsupported transaction type.",
                        item.type,
                        item.cloudId
                    );

                    continue;
                }

                result.transactionsRecovered++;

            } catch (error) {
                result.failed++;

                console.error(
                    "Transaction recovery failed:",
                    item.cloudId,
                    error
                );
            }
        }

        console.log("Cloud recovery completed.", result);

        return result;

    })();

    try {
        return await inventoryRecoveryPromise;
    } finally {
        inventoryRecoveryPromise = null;
    }
}
// =============================================
// 5. PRODUCT OPERATIONS
// =============================================

function saveProduct(product) {
    const timestamp = new Date().toISOString();

    const newProduct = {
        ...product,
        cloudId: product.cloudId || generateCloudId(),
        createdAt: product.createdAt || timestamp,
        updatedAt: timestamp,
        syncStatus: "pending"
    };

    const openingTransaction = {
        cloudId: generateCloudId(),
        cloudProductId: newProduct.cloudId,
        productName: newProduct.name,
        type: "OPENING_STOCK",
        quantity: newProduct.quantity,
        unitPrice: newProduct.sellingPrice,
        totalAmount: 0,
        note: "Initial product registration",
        createdAt: timestamp,
        syncStatus: "pending"
        
    };
    requirePermission("manage_inventory");

    return runTransaction(
        ["products", "transactions"],
        "readwrite",
        (transaction) => {
            const products = transaction.objectStore("products");
            const transactions = transaction.objectStore("transactions");

            const productRequest = products.add(newProduct);

            productRequest.onsuccess = () => {
                openingTransaction.productId = productRequest.result;
                transactions.add(openingTransaction);
            };

            return productRequest;
        }
    );
}


// =============================================
// PRODUCT UPLOAD TO SUPABASE
// =============================================

async function uploadProductToCloud(localProductId) {
    validateCloudConnection();

    // Retrieve the locally saved product.
    const products = await getAllProducts();

    const product = products.find(
        item => item.id === localProductId
    );

    if (!product) {
        throw new Error("Local product could not be found.");
    }

    if (!product.cloudId) {
        throw new Error("Product cloud ID is missing.");
    }

    // Retrieve the opening-stock transaction.
    const transactions = await getAllTransactions();

    const openingTransaction = transactions.find(
        item =>
            item.productId === localProductId &&
            item.type === "OPENING_STOCK"
    );

    if (!openingTransaction) {
        throw new Error(
            "Opening-stock transaction could not be found."
        );
    }

    if (
        !openingTransaction.cloudId ||
        openingTransaction.cloudProductId !== product.cloudId
    ) {
        throw new Error(
            "Opening-stock transaction has invalid cloud identifiers."
        );
    }

    // Create the cloud product with zero stock.
    // The opening-stock RPC will apply the actual quantity.
    const { error: productError } = await supabaseClient
        .from("products")
        .upsert(
            {
                id: product.cloudId,
                user_id: currentUserId,
                store_id: currentStoreId,
                name: product.name,
                category: product.category,
                quantity: 0,
                selling_price: product.sellingPrice,
                created_at: product.createdAt,
                updated_at: product.updatedAt
            },
            {
                onConflict: "id",
                ignoreDuplicates: true
            }
        );

    if (productError) {
        throw productError;
    }

    // Verify that the cloud product exists in the expected store.
    const { data: cloudProduct, error: verificationError } =
        await supabaseClient
            .from("products")
            .select("id, user_id, store_id, name, category")
            .eq("id", product.cloudId)
            .maybeSingle();

    if (verificationError) {
        throw verificationError;
    }

    if (!cloudProduct) {
        throw new Error(
            "The cloud product could not be verified."
        );
    }

    if (
        cloudProduct.user_id !== currentUserId ||
        cloudProduct.store_id !== currentStoreId ||
        cloudProduct.name !== product.name ||
        cloudProduct.category !== product.category
    ) {
        throw new Error(
            "The existing cloud product does not match this registration."
        );
    }

    // Apply opening stock through the atomic database function.
    const { data, error: stockError } = await supabaseClient.rpc(
        "process_inventory_transaction",
        {
            p_transaction_id: openingTransaction.cloudId,
            p_store_id: currentStoreId,
            p_product_id: product.cloudId,
            p_type: "OPENING_STOCK",
            p_quantity: openingTransaction.quantity,
            p_unit_price: openingTransaction.unitPrice ?? null,
            p_total_amount: openingTransaction.totalAmount ?? null,
            p_note: openingTransaction.note || null,
            p_created_at: openingTransaction.createdAt
        }
    );

    if (stockError) {
        throw stockError;
    }

    if (!data || data.success !== true) {
        throw new Error(
            "Supabase did not confirm the opening-stock transaction."
        );
    }

    // Mark both local records as synchronized.
    await updateLocalProductSyncStatus(
        localProductId,
        "synced"
    );

    await updateLocalTransactionSyncStatus(
        openingTransaction.cloudId,
        "synced"
    );

    console.log(
        "Product and opening stock synchronized:",
        product.name
    );

    return data;
}


function findExistingProduct(name, category) {
    const normalizedName = name.trim().toLowerCase();
    const normalizedCategory = category.trim().toLowerCase();

    return currentProducts.find((product) =>
        product.name.trim().toLowerCase() === normalizedName &&
        product.category.trim().toLowerCase() === normalizedCategory
    );
}

// =============================================
// 6. STOCK MOVEMENT
// =============================================

function recordStockMovement(productId, type, quantity, note) {
    return new Promise((resolve, reject) => {
        const transaction = db.transaction(
            ["products", "transactions"],
            "readwrite"
        );
            requirePermission("manage_inventory");

        const products = transaction.objectStore("products");
        const transactions = transaction.objectStore("transactions");

        let failure = null;
        let savedMovement = null;

        transaction.oncomplete = () => {
            resolve(savedMovement);
        };

        transaction.onabort = () => {
            reject(
                failure ||
                transaction.error ||
                new Error("Stock movement could not be saved.")
            );
        };

        transaction.onerror = () => {
            failure = failure || transaction.error;
        };

        const request = products.get(productId);

        request.onsuccess = () => {
            try {
                const product = request.result;

                if (!product) {
                    throw new Error("The selected product was not found.");
                }

                validatePositiveInteger(
                    quantity,
                    "Quantity must be a positive whole number."
                );

                if (!["Stock_In", "Stock_Out"].includes(type)) {
                    throw new Error("Invalid stock movement type.");
                }

                if (
                    !Number.isSafeInteger(product.quantity) ||
                    product.quantity < 0
                ) {
                    throw new Error("The existing product stock is invalid.");
                }

                if (type === "Stock_Out" && quantity > product.quantity) {
                    throw new Error(
                        `Insufficient stock. Available quantity: ${product.quantity}.`
                    );
                }

                const newQuantity = type === "Stock_In"
                    ? product.quantity + quantity
                    : product.quantity - quantity;

                if (!Number.isSafeInteger(newQuantity) || newQuantity < 0) {
                    throw new Error("The resulting stock quantity is invalid.");
                }

                const timestamp = new Date().toISOString();

                product.quantity = newQuantity;
                product.updatedAt = timestamp;

                products.put(product);

                savedMovement = {
    cloudId: generateCloudId(),
    cloudProductId: getCloudProductId(product),
    productId: product.id,
    productName: product.name,
    type,
    quantity,
    note: note || "",
    createdAt: timestamp,
    syncStatus: "pending"
};

                transactions.add(savedMovement);

            } catch (error) {
                failure = error;
                transaction.abort();
            }
        };
    });
}

async function replenishExistingProduct(product, quantity) {
    return recordStockMovement(
        product.id,
        "Stock_In",
        quantity,
        "Additional stock through product registration"
    );
}
// =============================================
// UPLOAD STOCK MOVEMENT TO SUPABASE
// =============================================

async function uploadStockMovementToCloud(savedMovement) {
    validateCloudConnection();

    if (!savedMovement.cloudId || !savedMovement.cloudProductId) {
        throw new Error("Stock movement or product cloud ID is missing.");
    }

    const { data, error } = await supabaseClient.rpc(
        "process_inventory_transaction",
        {
            p_transaction_id: savedMovement.cloudId,
            p_store_id: currentStoreId,
            p_product_id: savedMovement.cloudProductId,
            p_type: savedMovement.type,
            p_quantity: savedMovement.quantity,
            p_unit_price: null,
            p_total_amount: null,
            p_note: savedMovement.note || null,
            p_created_at: savedMovement.createdAt
        }
    );

    if (error) throw error;

    if (!data || data.success !== true) {
        throw new Error("Supabase did not confirm the stock movement.");
    }

    await updateLocalTransactionSyncStatus(
        savedMovement.cloudId,
        "synced"
    );

    console.log(
        "Stock movement synchronized:",
        savedMovement.productName
    );

    return data;
}

// =============================================
// 7. RECORD SALES
// =============================================

function recordSale(productId, quantity, unitPrice, note) {
    return new Promise((resolve, reject) => {
        const transaction = db.transaction(
            ["products", "transactions"],
            "readwrite"
        );

        const products = transaction.objectStore("products");
        const transactions = transaction.objectStore("transactions");

        let failure = null;
        let savedSale = null;

        transaction.oncomplete = () => {
            resolve(savedSale);
        };

        transaction.onabort = () => {
            reject(
                failure ||
                transaction.error ||
                new Error("The sale could not be saved.")
            );
        };

        transaction.onerror = () => {
            failure = failure || transaction.error;
        };

        const request = products.get(productId);

        request.onsuccess = () => {
            try {
                const product = request.result;

                if (!product) {
                    throw new Error("The selected product was not found.");
                }

                validatePositiveInteger(
                    quantity,
                    "Quantity sold must be a positive whole number."
                );

                validateMoney(
                    unitPrice,
                    "Enter a valid selling price."
                );

                if (
                    !Number.isSafeInteger(product.quantity) ||
                    product.quantity < 0
                ) {
                    throw new Error("The existing product stock is invalid.");
                }

                if (quantity > product.quantity) {
                    throw new Error(
                        `Insufficient stock. Available quantity: ${product.quantity}.`
                    );
                }

                const totalAmount = Math.round(
                    quantity * unitPrice * 100
                ) / 100;

                if (!Number.isFinite(totalAmount)) {
                    throw new Error("The sale amount is invalid.");
                }

                const timestamp = new Date().toISOString();

                product.quantity -= quantity;
                product.updatedAt = timestamp;

                products.put(product);

                savedSale = {
    cloudId: generateCloudId(),
    cloudProductId: getCloudProductId(product),
    productId: product.id,
    productName: product.name,
    type: "SALE",
    quantity,
    unitPrice,
    totalAmount,
    note: note || "Product sale",
    createdAt: timestamp,
    syncStatus: "pending"
};
                transactions.add(savedSale);

            } catch (error) {
                failure = error;
                transaction.abort();
            }
        };
    });
}


async function uploadSaleToCloud(savedSale) {
    validateCloudConnection();

    if (!savedSale.cloudId || !savedSale.cloudProductId) {
        throw new Error("Sale or product cloud ID is missing.");
    }

    const { data, error } = await supabaseClient.rpc(
        "process_inventory_transaction",
        {
            p_transaction_id: savedSale.cloudId,
            p_store_id: currentStoreId,
            p_product_id: savedSale.cloudProductId,
            p_type: "SALE",
            p_quantity: savedSale.quantity,
            p_unit_price: savedSale.unitPrice,
            p_total_amount: savedSale.totalAmount,
            p_note: savedSale.note || null,
            p_created_at: savedSale.createdAt
        }
    );

    if (error) throw error;

    if (!data || data.success !== true) {
        throw new Error("Supabase did not confirm the sale.");
    }

    await updateLocalTransactionSyncStatus(
        savedSale.cloudId,
        "synced"
    );

    console.log("Sale synchronized:", savedSale.productName);

    return data;
}

// =============================================
// 8. LOW STOCK ALERTS
// =============================================

function renderLowStockAlerts(products) {
    const lowStockCount = $("lowStockCount");
    const lowStockList = $("lowStockList");

    if (!lowStockCount || !lowStockList) return;

    const lowStockProducts = products.filter(
        product => product.quantity <= LOW_STOCK_THRESHOLD
    );

    lowStockCount.textContent = lowStockProducts.length;
    lowStockList.replaceChildren();

    if (lowStockProducts.length === 0) {
        const item = document.createElement("li");
        item.textContent = "No low-stock products.";
        lowStockList.appendChild(item);
        return;
    }

    for (const product of lowStockProducts) {
        const item = document.createElement("li");

        item.textContent = product.quantity === 0
            ? `${product.name} — OUT OF STOCK`
            : `${product.name} — ${product.quantity} unit(s) remaining`;

        lowStockList.appendChild(item);
    }
}

// =============================================
// 9. PRODUCT SELECTORS
// =============================================

function renderProductOptions(products) {
    const movementSelect = $("movementProduct");
    const saleSelect = $("saleProduct");

    if (!movementSelect || !saleSelect) return;

    const previousMovementValue = movementSelect.value;
    const previousSaleValue = saleSelect.value;

    movementSelect.replaceChildren();
    saleSelect.replaceChildren();

    const movementPlaceholder = document.createElement("option");
    movementPlaceholder.value = "";
    movementPlaceholder.textContent = "Select Product";
    movementSelect.appendChild(movementPlaceholder);

    const salePlaceholder = document.createElement("option");
    salePlaceholder.value = "";
    salePlaceholder.textContent = "Select Product";
    saleSelect.appendChild(salePlaceholder);

    for (const product of products) {
        const movementOption = document.createElement("option");
        movementOption.value = String(product.id);
        movementOption.textContent =
            `${product.name} (${product.quantity} in stock)`;

        movementSelect.appendChild(movementOption);

        const saleOption = document.createElement("option");
        saleOption.value = String(product.id);
        saleOption.textContent =
            `${product.name} (${product.quantity} in stock)`;

        saleSelect.appendChild(saleOption);
    }

    if (products.some(
        product => String(product.id) === previousMovementValue
    )) {
        movementSelect.value = previousMovementValue;
    }

    if (products.some(
        product => String(product.id) === previousSaleValue
    )) {
        saleSelect.value = previousSaleValue;
    }
}

// =============================================
// 10. TRANSACTION HISTORY
// =============================================

async function renderTransactions() {
    const transactions = await getAllTransactions();

    transactions.sort((a, b) => {
        return new Date(b.createdAt) - new Date(a.createdAt);
    });

    transactionTable.replaceChildren();

    for (const item of transactions) {
        const row = document.createElement("tr");

        appendCell(row, formatDate(item.createdAt));
        appendCell(row, item.productName || "Unknown product");

        appendCell(
            row,
            typeof item.type === "string"
                ? item.type.replaceAll("_", " ")
                : "Unknown transaction"
        );

        appendCell(row, item.quantity);

        appendCell(
            row,
            item.type === "SALE"
                ? formatCurrency(
                    item.totalAmount ??
                    (item.quantity * item.unitPrice)
                )
                : "—"
        );

        appendCell(row, item.note || "—");

        transactionTable.appendChild(row);
    }

    $("transactionMessage").textContent = transactions.length
        ? `${transactions.length} transaction(s) recorded.`
        : "No transactions recorded yet.";
}

// =============================================
// 11. TODAY'S SALES
// =============================================

async function renderTodaySales() {
    const transactions = await getAllTransactions();
    const now = new Date();

    const salesTotal = transactions.reduce((total, item) => {
        const date = new Date(item.createdAt);

        const isToday =
            !Number.isNaN(date.getTime()) &&
            date.getFullYear() === now.getFullYear() &&
            date.getMonth() === now.getMonth() &&
            date.getDate() === now.getDate();

        if (isToday && item.type === "SALE") {
            const amount = Number(
                item.totalAmount ??
                (item.quantity * item.unitPrice)
            );

            return total + (Number.isFinite(amount) ? amount : 0);
        }

        return total;
    }, 0);

    $("totalSales").textContent = formatCurrency(salesTotal);
}

// =============================================
// 12. RENDER INVENTORY
// =============================================

async function renderInventory() {
    const products = await getAllProducts();

    currentProducts = products;

    inventoryTable.replaceChildren();

    const searchTerm = inventorySearch.value.trim().toLowerCase();

    const filteredProducts = products.filter((product) => {
        return (
            product.name.toLowerCase().includes(searchTerm) ||
            product.category.toLowerCase().includes(searchTerm)
        );
    });

    for (const product of filteredProducts) {
        const row = document.createElement("tr");

        appendCell(row, product.category);
        appendCell(row, product.name);
        appendCell(row, product.quantity);
        appendCell(row, formatCurrency(product.sellingPrice));

        const actionCell = document.createElement("td");
        if (typeof hasPermission === "function" && hasPermission("edit_products")) {
            const editButton = document.createElement("button");
            editButton.type = "button";
            editButton.className = "edit-product-button";
            editButton.textContent = "Edit";
            editButton.dataset.productId = String(product.id);
            editButton.setAttribute("aria-label", `Edit ${product.name}`);
            actionCell.appendChild(editButton);
        } else {
            actionCell.textContent = "—";
        }
        row.appendChild(actionCell);

        inventoryTable.appendChild(row);
    }

    $("totalProducts").textContent = products.length;

    $("totalStock").textContent = products.reduce(
        (total, product) => total + product.quantity,
        0
    );

    renderLowStockAlerts(products);

    $("inventoryMessage").textContent = filteredProducts.length
        ? `${filteredProducts.length} product(s) displayed.`
        : "No matching products found.";

    renderProductOptions(products);

    await renderTransactions();
    await renderTodaySales();
}

// =============================================
// OWNER-ONLY PRODUCT DETAILS EDITING
// =============================================

const editProductDialog = $("editProductDialog");
const editProductForm = $("editProductForm");

inventoryTable.addEventListener("click", (event) => {
    const button = event.target.closest(".edit-product-button");
    if (!button) return;

    try {
        requirePermission("edit_products");
        const product = currentProducts.find(
            item => String(item.id) === button.dataset.productId
        );

        if (!product) {
            throw new Error("The selected product could not be found. Refresh and try again.");
        }

        $("editProductId").value = String(product.id);
        $("editProductName").value = product.name;
        $("editProductCategory").value = product.category;
        $("editProductSellingPrice").value = String(product.sellingPrice);
        editProductDialog.showModal();
    } catch (error) {
        alert(error.message || "You are not allowed to edit products.");
    }
});

$("cancelProductEdit").addEventListener("click", () => {
    editProductDialog.close();
    editProductForm.reset();
});

editProductForm.addEventListener("submit", async (event) => {
    event.preventDefault();

    const saveButton = $("saveProductEdit");
    saveButton.disabled = true;

    try {
        requirePermission("edit_products");
        validateCloudConnection();

        const localId = Number($("editProductId").value);
        const existing = currentProducts.find(item => item.id === localId);
        if (!existing) {
            throw new Error("Product not found. Refresh the inventory and try again.");
        }
        if (!existing.cloudId) {
            throw new Error("This product has no cloud record ID. Synchronize it before editing.");
        }

        const name = $("editProductName").value.trim();
        const category = $("editProductCategory").value;
        const sellingPrice = Number($("editProductSellingPrice").value);

        if (!name || !category || !Number.isFinite(sellingPrice) || sellingPrice < 0) {
            throw new Error("Enter a valid product name, category and selling price.");
        }

        // Update Supabase first. Local data is not changed unless the cloud confirms success.
        const { data: updatedRows, error } = await supabaseClient
            .from("products")
            .update({
                name,
                category,
                selling_price: sellingPrice
            })
            .eq("id", existing.cloudId)
            .eq("store_id", currentStoreId)
            .select("id")
            .limit(1);

        if (error) throw error;
        if (!updatedRows || updatedRows.length !== 1) {
            throw new Error("No cloud product was updated. Check the owner permission and product access.");
        }

        await runTransaction("products", "readwrite", (transaction) => {
            const store = transaction.objectStore("products");
            const request = store.get(localId);
            request.onsuccess = () => {
                const product = request.result;
                if (!product || product.cloudId !== existing.cloudId) {
                    throw new Error("Local product changed during the update. Refresh to synchronize.");
                }
                product.name = name;
                product.category = category;
                product.sellingPrice = sellingPrice;
                product.updatedAt = new Date().toISOString();
                product.syncStatus = "synced";
                store.put(product);
            };
        });

        editProductDialog.close();
        editProductForm.reset();
        await renderInventory();
        alert("Product details updated successfully. Stock quantity and transaction history were preserved.");
    } catch (error) {
        console.error("Product update failed:", error);
        alert("Product update failed: " + (error.message || "Unknown error."));
    } finally {
        saveButton.disabled = false;
    }
});

// =============================================
// 13. REGISTER PRODUCT
// =============================================

productForm.addEventListener("submit", async (event) => {
    event.preventDefault();

        try {
        requirePermission("manage_inventory");
    } catch (error) {
        alert(error.message);
        return;
    }
    const name = $("productName").value.trim();
    const category = $("category").value;
    const quantity = Number($("quantity").value);
    const sellingPrice = Number($("sellingPrice").value);

    if (!name || !category) {
        alert("Enter a product name and select a category.");
        return;
    }

    if (!Number.isSafeInteger(quantity) || quantity < 1) {
        alert("Opening stock must be a positive whole number.");
        return;
    }

    if (!Number.isFinite(sellingPrice) || sellingPrice < 0) {
        alert("Enter a valid selling price.");
        return;
    }

    try {
        currentProducts = await getAllProducts();

        const existingProduct = findExistingProduct(name, category);

        // EXISTING PRODUCT: REPLENISH STOCK
        if (existingProduct) {
            const confirmReplenishment = confirm(
                `This product already exists in your inventory.\n\n` +
                `Product: ${existingProduct.name}\n` +
                `Category: ${existingProduct.category}\n` +
                `Current Stock: ${existingProduct.quantity}\n` +
                `Additional Stock: ${quantity}\n` +
                `New Stock: ${existingProduct.quantity + quantity}\n\n` +
                `Do you want to add this quantity to the existing product?`
            );

            if (!confirmReplenishment) return;

            const savedMovement = await replenishExistingProduct(
                existingProduct,
                quantity
            );

            // Upload the replenishment transaction to Supabase.
            await uploadStockMovementToCloud(savedMovement);

            productForm.reset();
            await renderInventory();

            alert("Existing product stock replenished and synchronized successfully.");
            return;
        }

        // NEW PRODUCT: REGISTER AND UPLOAD
        const product = {
            name,
            category,
            quantity,
            sellingPrice,
            cloudId: generateCloudId(),
            createdAt: new Date().toISOString()
        };

        await saveProduct(product);

        const savedProducts = await getAllProducts();

        const savedProduct = savedProducts.find(
            item => item.cloudId === product.cloudId
        );

        if (!savedProduct) {
            throw new Error("Saved product could not be found.");
        }

        await uploadProductToCloud(savedProduct.id);

        productForm.reset();
        await renderInventory();

        alert("New product registered and uploaded successfully.");

    } catch (error) {
        console.error("Product registration failed:", error);

        alert(
            "Product registration failed: " +
            (error.message || "Unknown error.")
        );
    }
});

// =============================================
// 14. STOCK IN / STOCK OUT
// =============================================

stockMovementForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
        requirePermission("manage_inventory");
    } catch (error) {
        alert(error.message);
        return;
    }
    const productId = Number($("movementProduct").value);
    const type = $("movementType").value;
    const quantity = Number($("movementQuantity").value);
    const note = $("movementNote").value.trim();

    if (!Number.isSafeInteger(productId) || productId < 1) {
        alert("Please select a product.");
        return;
    }

    if (!["Stock_In", "Stock_Out"].includes(type)) {
        alert("Please select Stock In or Stock Out.");
        return;
    }

    if (!Number.isSafeInteger(quantity) || quantity < 1) {
        alert("Quantity must be a positive whole number.");
        return;
    }

    try {
    const savedMovement = await recordStockMovement(
        productId,
        type,
        quantity,
        note
    );

    await uploadStockMovementToCloud(savedMovement);

    stockMovementForm.reset();

        await renderInventory();

        alert("Stock movement recorded successfully.");
    } catch (error) {
        console.error("Stock movement failed:", error);

        alert(
            "Stock movement failed: " +
            (error.message || "Unknown error.")
        );
    }
});

// =============================================
// 21. APPLICATION INITIALIZATION
// =============================================

async function initializeApp(storeId) {
    if (!storeId) {
        throw new Error("A valid store ID is required to initialize the app.");
    }

    // Capture the requested store for this initialization.
    const requestedStoreId = storeId;
    const requiredDatabaseName = `${DB_BASE_NAME}_${requestedStoreId}`;

    // Do not initialize a database belonging to another store.
    if (db && activeDatabaseName !== requiredDatabaseName) {
        closeActiveDatabase();
    }

    // Open the requested store database if no valid connection exists.
    if (!db) {
        await openDatabase(requestedStoreId);
    }

    // Confirm the database connection belongs to the requested store.
    getActiveDatabase(requestedStoreId);

    // Load inventory only after database identity has been verified.
    currentProducts = await getAllProducts();

    // Confirm the database context is still valid before rendering.
    getActiveDatabase(requestedStoreId);

    await renderInventory();
}

// Explicitly expose the function to auth.js.
window.initializeApp = initializeApp;

// =============================================
// 15. SALES FORM
// =============================================

function updateSaleEstimate() {
    const quantity = Number($("saleQuantity").value);
    const unitPrice = Number($("saleUnitPrice").value);

    const total =
        Number.isSafeInteger(quantity) &&
        Number.isFinite(unitPrice) &&
        quantity > 0 &&
        unitPrice >= 0
            ? quantity * unitPrice
            : 0;

    $("saleTotal").textContent = formatCurrency(total);
}

$("saleQuantity").addEventListener("input", updateSaleEstimate);
$("saleUnitPrice").addEventListener("input", updateSaleEstimate);

$("saleProduct").addEventListener("change", () => {
    const productId = Number($("saleProduct").value);

    const product = currentProducts.find(
        item => item.id === productId
    );

    if (product) {
        $("saleUnitPrice").value = product.sellingPrice;
    }

    updateSaleEstimate();
});

salesForm.addEventListener("submit", async (event) => {
    event.preventDefault();

    const productId = Number($("saleProduct").value);
    const quantity = Number($("saleQuantity").value);
    const unitPrice = Number($("saleUnitPrice").value);
    const note = $("saleNote").value.trim();

    if (!Number.isSafeInteger(productId) || productId < 1) {
        alert("Please select a product.");
        return;
    }

    if (!Number.isSafeInteger(quantity) || quantity < 1) {
        alert("Quantity sold must be a positive whole number.");
        return;
    }

    if (!Number.isFinite(unitPrice) || unitPrice < 0) {
        alert("Enter a valid selling price.");
        return;
    }

    try {
       const savedSale = await recordSale(
    productId,
    quantity,
    unitPrice,
    note
);

await uploadSaleToCloud(savedSale);

        salesForm.reset();

        $("saleTotal").textContent = formatCurrency(0);

        await renderInventory();

        $("saleMessage").textContent = "Sale recorded successfully.";

        alert("Sale recorded successfully.");

    } catch (error) {
        console.error("Sale recording failed:", error);

        alert(error.message || "Unable to record sale.");
    }
});

// =============================================
// 16. DATABASE BACKUP
// =============================================

async function backupDatabase() {
    try {
        requirePermission("manage_backup");

        if (!db || !activeDatabaseName || !currentStoreId) {
            throw new Error(
                "The active store database is not initialized."
            );
        }

        const storeId = currentStoreId;
        const databaseName = activeDatabaseName;

        const products = await getAllProducts();
        const transactions = await getAllTransactions();

        // Ensure the user has not switched stores during backup.
        if (
            currentStoreId !== storeId ||
            activeDatabaseName !== databaseName
        ) {
            throw new Error(
                "Store context changed. Please retry the backup."
            );
        }

        const backupData = {
            application: "Nou231111796 Inventory Management System",
            backupFormat: "nou231111796-inventory-backup",
            backupVersion: 1,
            databaseName,
            databaseVersion: DB_VERSION,
            storeId,
            exportedAt: new Date().toISOString(),
            products,
            transactions
        };

        const file = new Blob(
            [JSON.stringify(backupData, null, 2)],
            { type: "application/json" }
        );

        const downloadUrl = URL.createObjectURL(file);
        const link = document.createElement("a");

        link.href = downloadUrl;
        link.download =
            `Nou231111796_Backup_${new Date().toISOString().slice(0, 10)}.json`;

        document.body.appendChild(link);
        link.click();
        link.remove();

        setTimeout(() => {
            URL.revokeObjectURL(downloadUrl);
        }, 1000);

        $("backupMessage").textContent =
            "Database backup downloaded successfully.";

    } catch (error) {
        console.error("Backup failed:", error);

        $("backupMessage").textContent =
            "Backup failed: " + error.message;
    }
}

// =============================================
// 17. BACKUP VALIDATION
// =============================================

function validateBackup(data, expectedStoreId) {
    if (!data || typeof data !== "object") {
        throw new Error("Invalid backup file.");
    }

    if (data.backupFormat !== "nou231111796-inventory-backup") {
        throw new Error("This is not a Nou231111796 inventory backup.");
    }

    if (data.backupVersion !== 1) {
        throw new Error("Unsupported backup format version.");
    }

    if (!expectedStoreId || typeof expectedStoreId !== "string") {
        throw new Error("The active store could not be identified.");
    }

    if (data.storeId !== expectedStoreId) {
        throw new Error(
            "This backup belongs to another store. Restoration was blocked."
        );
    }

    const expectedDatabaseName = `${DB_BASE_NAME}_${expectedStoreId}`;

    if (data.databaseName !== expectedDatabaseName) {
        throw new Error("Database name does not match the active store.");
    }

    if (data.databaseVersion !== DB_VERSION) {
        throw new Error("Database version does not match.");
    }

    if (
        !Array.isArray(data.products) ||
        !Array.isArray(data.transactions)
    ) {
        throw new Error("Backup products or transactions are invalid.");
    }

    const productIds = new Set();

    for (const product of data.products) {
        if (
            !Number.isSafeInteger(product.id) ||
            product.id < 1 ||
            typeof product.name !== "string" ||
            !product.name.trim() ||
            typeof product.category !== "string" ||
            !product.category.trim() ||
            !Number.isSafeInteger(product.quantity) ||
            product.quantity < 0 ||
            !Number.isFinite(product.sellingPrice) ||
            product.sellingPrice < 0
        ) {
            throw new Error("A product record contains invalid data.");
        }

        if (productIds.has(product.id)) {
            throw new Error("Duplicate product ID found.");
        }

        productIds.add(product.id);
    }

    const transactionIds = new Set();

    const allowedTypes = [
        "OPENING_STOCK",
        "SALE",
        "Stock_In",
        "Stock_Out"
    ];

    for (const item of data.transactions) {
        if (
            !Number.isSafeInteger(item.id) ||
            item.id < 1 ||
            !Number.isSafeInteger(item.productId) ||
            !productIds.has(item.productId) ||
            !Number.isSafeInteger(item.quantity) ||
            item.quantity < 1 ||
            !allowedTypes.includes(item.type) ||
            typeof item.createdAt !== "string" ||
            Number.isNaN(new Date(item.createdAt).getTime())
        ) {
            throw new Error("A transaction record contains invalid data.");
        }

        if (item.type === "SALE") {
            if (
                !Number.isFinite(item.unitPrice) ||
                item.unitPrice < 0 ||
                !Number.isFinite(
                    item.totalAmount ??
                    item.quantity * item.unitPrice
                )
            ) {
                throw new Error("A sale record contains an invalid amount.");
            }
        }

        if (transactionIds.has(item.id)) {
            throw new Error("Duplicate transaction ID found.");
        }

        transactionIds.add(item.id);
    }

    return true;
}
// =============================================
// 18. RESTORE DATABASE
// =============================================

async function restoreDatabase(file) {
    requirePermission("manage_backup");

    if (!db || !activeDatabaseName || !currentStoreId) {
        throw new Error(
            "The active store database is not initialized."
        );
    }

    const storeId = currentStoreId;
    const databaseName = activeDatabaseName;

    if (!file || typeof file.text !== "function") {
        throw new Error("Please select a valid backup file.");
    }

    const text = await file.text();
    const backupData = JSON.parse(text);

    // Validate the backup against the authenticated store.
    validateBackup(backupData, storeId);

    // Confirm that the active store context has not changed.
    if (
        currentStoreId !== storeId ||
        activeDatabaseName !== databaseName
    ) {
        throw new Error(
            "Store context changed. Restoration was cancelled."
        );
    }

    const products = await getAllProducts();
    const transactions = await getAllTransactions();

    if (products.length > 0 || transactions.length > 0) {
        throw new Error(
            "Restoration requires an empty database. " +
            "Your existing inventory has not been changed."
        );
    }

    // Check the store context again before writing.
    if (
        !db ||
        currentStoreId !== storeId ||
        activeDatabaseName !== databaseName
    ) {
        throw new Error(
            "The active store database changed. Restoration was cancelled."
        );
    }

    return new Promise((resolve, reject) => {
        let transaction;

        try {
            transaction = db.transaction(
                ["products", "transactions"],
                "readwrite"
            );

            const productStore = transaction.objectStore("products");
            const transactionStore =
                transaction.objectStore("transactions");

            transaction.oncomplete = () => resolve();

            transaction.onabort = () => {
                reject(
                    transaction.error ||
                    new Error("Database restoration was aborted.")
                );
            };

            transaction.onerror = () => {
                reject(
                    transaction.error ||
                    new Error("Database restoration failed.")
                );
            };

            for (const product of backupData.products) {
                productStore.put(product);
            }

            for (const item of backupData.transactions) {
                transactionStore.put(item);
            }

        } catch (error) {
            if (transaction) {
                try {
                    transaction.abort();
                } catch (_) {
                    // The transaction may already have completed.
                }
            }

            reject(error);
        }
    });
}

// =============================================
// 19. BACKUP AND RESTORE EVENT LISTENERS
// =============================================

$("backupButton").addEventListener("click", backupDatabase);

$("restoreButton").addEventListener("click", () => {
    $("restoreFile").click();
});

$("restoreFile").addEventListener("change", async (event) => {
    const file = event.target.files[0];

    if (!file) return;

    try {
        const confirmed = confirm(
            "You are about to restore a Nou231111796 inventory backup.\n\n" +
            "Restoration is only allowed when the database is empty.\n\n" +
            "Do you want to continue?"
        );

        if (!confirmed) return;

        await restoreDatabase(file);

        await renderInventory();

        $("backupMessage").textContent =
            "Database restored successfully.";

        alert("Inventory and transaction history restored successfully.");

    } catch (error) {
        console.error("Database restoration failed:", error);

        $("backupMessage").textContent =
            "Restoration failed: " + error.message;

        alert(error.message);

    } finally {
        event.target.value = "";
    }
});

// =============================================
// 20. INVENTORY SEARCH
// =============================================

inventorySearch.addEventListener("input", () => {
    renderInventory().catch((error) => {
        console.error("Inventory refresh failed:", error);
    });
});






