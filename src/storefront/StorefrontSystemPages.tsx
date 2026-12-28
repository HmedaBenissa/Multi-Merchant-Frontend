import {
    ArrowLeft,
    ArrowRight,
    Banknote,
    Check,
    CheckCircle2,
    ChevronRight,
    Copy,
    CreditCard,
    Eye,
    EyeOff,
    ImageUp,
    LoaderCircle,
    Landmark,
    MessageCircle,
    LockKeyhole,
    Minus,
    PackageCheck,
    Plus,
    Printer,
    Search,
    ShieldCheck,
    ShoppingBag,
    SlidersHorizontal,
    Sparkles,
    Truck,
} from "lucide-react";

import {
    useEffect,
    useMemo,
    useRef,
    useState,
    type CSSProperties,
    type FormEvent,
} from "react";

import {
    createPublicStorefrontOrder,
    getLastPublicOrder,
    getPublicOrderAccess,
    requestPublicDigitalDeliveryOtp,
    storeLastPublicOrder,
    submitPublicOrderPaymentProof,
    verifyPublicDigitalDeliveryOtp,
    type PublicOrder,
    type PublicDigitalDelivery,
    type PublicPaymentMethod,
} from "../services/publicOrderApi";

import {
    getPublicPaymentOptions,
    type PublicPaymentOptions,
} from "../services/publicPaymentApi";

import {
    getPublicShippingOptions,
    getPublicShippingQuote,
    shippingAreaValue,
    type PublicShippingOptions,
    type PublicShippingQuote,
} from "../services/publicShippingApi";

import {
    ApiError,
} from "../services/apiClient";

import {
    getPublicEzonePayStatus,
} from "../services/ezonePayApi";

import {
    useStorefrontRuntime,
} from "./StorefrontRuntime";

import {
    formatStorefrontMoney,
} from "./storefrontMoney";

import {
    printOrderReceipt,
} from "../utils/orderReceipt";

import {
    colorMaximumQuantity,
    getPrimaryProductImage,
    getProductGallery,
    isProductAvailable,
    productAvailabilityLabel,
    productMaximumQuantity,
    productPriceForColor,
    productStartingPrice,
} from "./storefrontProduct";

import type {
    StorefrontCatalogSettings,
    StorefrontContactSettings,
    StorefrontProductPageSettings,
} from "./storefrontTypes";

function normalizeWhatsAppPhone(value: string): string | null {
    let digits = value.replace(/\D/g, "");

    if (digits.startsWith("00")) {
        digits = digits.slice(2);
    }

    if (digits.startsWith("0")) {
        digits = `218${digits.slice(1)}`;
    } else if (/^9\d{8}$/.test(digits)) {
        // Libyan mobile numbers are often saved without the local leading 0
        // or the international +218 prefix, for example 912345678.
        digits = `218${digits}`;
    }

    if (!/^2189\d{8}$/.test(digits) && !/^\d{8,15}$/.test(digits)) {
        return null;
    }

    return digits;
}

function isBankTransferPaymentMethod(value: unknown): boolean {
    if (typeof value !== "string") {
        return false;
    }

    return value
        .trim()
        .replace(/[\s_-]+/g, "")
        .toLowerCase() === "banktransfer";
}

function paymentProofFileError(file: File | null): string | null {
    if (!file) return null;
    if (!["image/jpeg", "image/png"].includes(file.type)) {
        return "Only JPG and PNG payment proof images are supported";
    }
    if (file.size <= 0 || file.size > 5 * 1024 * 1024) {
        return "Payment proof image cannot exceed 5 MB";
    }
    return null;
}

function isEzonePayPaymentMethod(value: unknown): boolean {
    if (typeof value !== "string") {
        return false;
    }

    return value
        .trim()
        .replace(/[\s_-]+/g, "")
        .toLowerCase() === "ezonepay";
}

function absoluteReceiptUrl(value: string | null): string | null {
    if (!value || typeof window === "undefined") {
        return null;
    }

    try {
        return new URL(value, window.location.origin).toString();
    } catch {
        return null;
    }
}

function whatsAppOrderMessage(order: PublicOrder): string {
    const receiptUrl = absoluteReceiptUrl(order.receiptUrl);
    const bankTransfer = isBankTransferPaymentMethod(order.paymentMethod) ||
        order.paymentStatus === "AwaitingReview";
    const card = isEzonePayPaymentMethod(order.paymentMethod);
    const method = bankTransfer ? "Bank transfer" : card ? "Card" : "Cash on delivery";
    const money = (amount: number) => formatStorefrontMoney(amount, order.currency);
    const lines = [
        `Hello, I placed order #${String(order.id).padStart(6, "0")} in your shop.`,
        "",
        `Customer: ${order.customerName}`,
        `Phone: ${order.customerPhone ?? "Not provided"}`,
        `Payment method: ${method}`,
        `Items: ${money(order.subtotal)}`,
        `Delivery: ${money(order.shippingAmount)}`,
        `Total: ${money(order.totalAmount)}`,
        `Cash due on delivery: ${money(order.cashDueOnDelivery)}`,
    ];
    if (receiptUrl) lines.push("", "Order receipt:", receiptUrl);
    return lines.join("\n");
}

interface DarbAssabilPublicErrorBody {
    code?: string;
    message?: string;
}

function publicShippingQuoteError(
    exception: unknown,
): string {
    if (!(exception instanceof ApiError)) {
        return "Delivery price could not be calculated. Try again.";
    }

    const body =
        exception.responseBody as
            | DarbAssabilPublicErrorBody
            | undefined;
    const code = body?.code ?? "";

    if (
        code === "DARB_ASSABIL_PICKUP_DETAILS_REQUIRED" ||
        code === "DARB_ASSABIL_SHIPPING_NOT_CONFIGURED" ||
        code === "DARB_ASSABIL_CHECKOUT_UNAVAILABLE"
    ) {
        return "Delivery is not fully configured for this store.";
    }

    if (
        code === "DARB_ASSABIL_CREDENTIALS_REJECTED" ||
        code === "DARB_ASSABIL_UNAVAILABLE" ||
        code === "DARB_ASSABIL_RATE_LIMITED"
    ) {
        return "The delivery provider is temporarily unavailable.";
    }

    if (
        code === "DARB_ASSABIL_REQUEST_FAILED" &&
        body?.message
    ) {
        return body.message;
    }

    return "Delivery price could not be calculated. Try again.";
}

export function ProductsPageView({
    settings,
}: {
    settings: StorefrontCatalogSettings;
}) {
    const {
        products,
        currency,
        addToCart,
        navigateTo,
    } = useStorefrontRuntime();

    const [query, setQuery] = useState("");
    const [category, setCategory] =
        useState("");
    const [sort, setSort] =
        useState(settings.defaultSort);
    const [filtersOpen, setFiltersOpen] =
        useState(false);
    const [inStockOnly, setInStockOnly] =
        useState(false);

    const categories = useMemo(() => [
        "",
        ...Array.from(new Set(
            products
                .map((product) => product.categoryName?.trim() ?? "")
                .filter(Boolean),
        )).sort((first, second) => first.localeCompare(second)),
    ], [products]);

    const filteredProducts = useMemo(() => {
        const normalized =
            query.trim().toLowerCase();

        const result = products.filter(
            (product) => {
                const matchesQuery =
                    !normalized ||
                    product.name
                        .toLowerCase()
                        .includes(normalized) ||
                    (product.description ?? "")
                        .toLowerCase()
                        .includes(normalized);

                const matchesCategory =
                    category === "" || product.categoryName === category;

                const matchesAvailability =
                    !inStockOnly ||
                    isProductAvailable(product);

                return (
                    matchesQuery &&
                    matchesCategory &&
                    matchesAvailability
                );
            },
        );

        return [...result].sort((a, b) => {
            if (sort === "price-asc") {
                return a.price - b.price;
            }

            if (sort === "price-desc") {
                return b.price - a.price;
            }

            if (sort === "name") {
                return a.name.localeCompare(b.name);
            }

            return b.id - a.id;
        });
    }, [
        category,
        inStockOnly,
        products,
        query,
        sort,
    ]);

    const activeFilterCount =
        Number(category !== "") + Number(inStockOnly);

    const clearFilters = () => {
        setCategory("");
        setInStockOnly(false);
    };

    useEffect(() => {
        if (!filtersOpen) {
            return;
        }

        const closeOnEscape = (event: KeyboardEvent) => {
            if (event.key === "Escape") {
                setFiltersOpen(false);
            }
        };

        window.addEventListener("keydown", closeOnEscape);

        return () =>
            window.removeEventListener("keydown", closeOnEscape);
    }, [filtersOpen]);

    return (
        <main className="sf-system-page">
            <section className="sf-catalog-hero sf-container">
                <div>
                    <p className="sf-eyebrow">
                        <span />
                        The collection
                    </p>
                    <h1>{settings.heading}</h1>
                    <p>{settings.description}</p>
                </div>

                <div className="sf-catalog-search">
                    <Search size={18} />
                    <input
                        value={query}
                        onChange={(event) =>
                            setQuery(
                                event.target.value,
                            )
                        }
                        placeholder="Search products"
                        aria-label="Search products"
                    />
                </div>
            </section>

            <section className="sf-container sf-catalog-layout">
                <button
                    type="button"
                    className={[
                        "sf-catalog-filter-backdrop",
                        filtersOpen
                            ? "sf-catalog-filter-backdrop--open"
                            : "",
                    ].join(" ")}
                    aria-label="Close filters"
                    onClick={() => setFiltersOpen(false)}
                />

                <aside
                    className={[
                        "sf-catalog-filters",
                        filtersOpen
                            ? "sf-catalog-filters--open"
                            : "",
                    ].join(" ")}
                    aria-label="Product filters"
                >
                    <div className="sf-catalog-filters__title">
                        <div>
                            <strong>Filters</strong>
                            <small>
                                {activeFilterCount > 0
                                    ? `${activeFilterCount} active`
                                    : "Narrow your results"}
                            </small>
                        </div>
                        <button
                            type="button"
                            onClick={() =>
                                setFiltersOpen(false)
                            }
                        >
                            Close
                        </button>
                    </div>

                    {settings.showCategoryFilters &&
                        categories.length > 1 && (
                        <div className="sf-filter-group">
                            <h3>Category</h3>
                            {categories.map((item) => (
                                <button
                                    type="button"
                                    key={item}
                                    className={
                                        item === category
                                            ? "is-active"
                                            : ""
                                    }
                                    onClick={() =>
                                        setCategory(item)
                                    }
                                >
                                <span>{item || "All"}</span>
                                    {item === category && (
                                        <Check size={14} />
                                    )}
                                </button>
                            ))}
                        </div>
                    )}

                    {settings.showAvailabilityFilter && (
                        <div className="sf-filter-group">
                            <h3>Availability</h3>
                            <label>
                                <input
                                    type="checkbox"
                                    checked={inStockOnly}
                                    onChange={(event) =>
                                        setInStockOnly(
                                            event.target.checked,
                                        )
                                    }
                                />
                                In stock only
                            </label>
                        </div>
                    )}

                    {settings.showPriceFilter && (
                        <div className="sf-filter-group">
                            <h3>Price</h3>
                            <div className="sf-price-preview">
                                <span>
                                    {formatStorefrontMoney(
                                        0,
                                        currency,
                                    )}
                                </span>
                                <span>
                                    {formatStorefrontMoney(
                                        500,
                                        currency,
                                    )}+
                                </span>
                            </div>
                            <input
                                type="range"
                                min="0"
                                max="500"
                                defaultValue="500"
                                aria-label="Maximum price"
                            />
                        </div>
                    )}

                    <div className="sf-catalog-filter-actions">
                        <button
                            type="button"
                            className="sf-catalog-filter-actions__clear"
                            disabled={activeFilterCount === 0}
                            onClick={clearFilters}
                        >
                            Clear filters
                        </button>
                        <button
                            type="button"
                            className="sf-catalog-filter-actions__apply"
                            onClick={() => setFiltersOpen(false)}
                        >
                            {`Show ${filteredProducts.length} products`}
                        </button>
                    </div>
                </aside>

                <div className="sf-catalog-results">
                    <div className="sf-catalog-toolbar">
                        <div>
                            <strong>
                                {filteredProducts.length}
                            </strong>{" "}
                            products
                        </div>

                        <div className="sf-catalog-toolbar__actions">
                            <button
                                type="button"
                                className="sf-filter-toggle"
                                onClick={() =>
                                    setFiltersOpen(true)
                                }
                                aria-expanded={filtersOpen}
                            >
                                <SlidersHorizontal
                                    size={16}
                                />
                                Filters
                                {activeFilterCount > 0 && (
                                    <span className="sf-filter-toggle__count">
                                        {activeFilterCount}
                                    </span>
                                )}
                            </button>

                            <select
                                value={sort}
                                onChange={(event) =>
                                    setSort(
                                        event.target
                                            .value as typeof sort,
                                    )
                                }
                                aria-label="Sort products"
                            >
                                <option value="newest">
                                    Newest
                                </option>
                                <option value="price-asc">
                                    Price: low to high
                                </option>
                                <option value="price-desc">
                                    Price: high to low
                                </option>
                                <option value="name">
                                    Name
                                </option>
                            </select>
                        </div>
                    </div>

                    <div
                        className="sf-catalog-grid"
                        style={{
                            "--sf-catalog-columns":
                                settings.columns,
                        } as CSSProperties}
                    >
                        {filteredProducts.map(
                            (product) => {
                                const productImage =
                                    getPrimaryProductImage(
                                        product,
                                    )?.trim() || null;

                                return (
                                <article
                                    key={product.id}
                                    className={[
                                        "sf-catalog-card",
                                        isProductAvailable(product)
                                            ? ""
                                            : "is-sold-out",
                                    ].join(" ")}
                                >
                                    <button
                                        type="button"
                                        className="sf-catalog-card__image"
                                        onClick={() =>
                                            navigateTo(
                                                `/products/${product.slug}`,
                                            )
                                        }
                                    >
                                        {productImage ? (
                                            <img
                                                src={productImage}
                                                alt={
                                                    product.name
                                                }
                                                loading="lazy"
                                                decoding="async"
                                            />
                                        ) : (
                                            <span>
                                                Product image
                                            </span>
                                        )}
                                        {product.featured && (
                                            <span className="sf-catalog-card__badge">
                                                Featured
                                            </span>
                                        )}
                                        {!isProductAvailable(product) && (
                                            <span className="sf-catalog-card__availability">
                                                Out of stock
                                            </span>
                                        )}
                                    </button>

                                    <div className="sf-catalog-card__body">
                                        <button
                                            type="button"
                                            onClick={() =>
                                                navigateTo(
                                                    `/products/${product.slug}`,
                                                )
                                            }
                                        >
                                            <span>
                                                {product.productType === "Digital"
                                                    ? "Digital product"
                                                    : product.featured
                                                      ? "Featured"
                                                      : "Product"}
                                            </span>
                                            <strong>
                                                {product.name}
                                            </strong>
                                        </button>

                                        <div>
                                            <span>
                                                {formatStorefrontMoney(
                                                    productStartingPrice(product),
                                                    product.currency ||
                                                        currency,
                                                )}
                                            </span>

                                            {settings.showQuickAdd && (
                                                <button
                                                    type="button"
                                                    disabled={
                                                        !isProductAvailable(
                                                            product,
                                                        )
                                                    }
                                                    onClick={() =>
                                                        addToCart(
                                                            product,
                                                        )
                                                    }
                                                >
                                                    <Plus size={15} />
                                                    {isProductAvailable(product)
                                                        ? "Add"
                                                        : "Sold out"}
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                </article>
                                );
                            },
                        )}
                    </div>

                    {filteredProducts.length === 0 && (
                        <div className="sf-empty-state">
                            <Search size={26} />
                            <h2>No matching products</h2>
                            <p>
                                Try a different search or
                                availability filter.
                            </p>
                        </div>
                    )}
                </div>
            </section>
        </main>
    );
}

export function ProductDetailsPageView({
    settings,
    productSlug,
}: {
    settings: StorefrontProductPageSettings;
    productSlug?: string | null;
}) {
    const {
        products,
        addToCart,
        navigateTo,
    } = useStorefrontRuntime();

    const product = productSlug
        ? products.find(
              (candidate) =>
                  candidate.slug === productSlug,
          )
        : products[0];
    const primaryImage =
        product
            ? getPrimaryProductImage(
                  product,
              )?.trim() || null
            : null;
    const firstColorImage =
        product?.colors.find(
            (color) => color.stockQuantity > 0,
        )?.imageUrls[0] ?? product?.colors[0]?.imageUrls[0] ?? null;
    const initialColorHex =
        product?.colors.find(
            (color) => color.stockQuantity > 0,
        )?.hex ?? product?.colors[0]?.hex ?? null;

    const [quantity, setQuantity] =
        useState(1);

    const [activeImage, setActiveImage] =
        useState(primaryImage);
    const [selectedColorHex, setSelectedColorHex] = useState<string | null>(null);

    useEffect(() => {
        setActiveImage(firstColorImage ?? primaryImage);
        setQuantity(1);
        setSelectedColorHex(initialColorHex);
    }, [firstColorImage, initialColorHex, product?.id, primaryImage]);

    if (!product) {
        return (
            <div className="sf-empty-state sf-container">
                <ShoppingBag size={28} />
                <h1>Product unavailable</h1>
                <button
                    type="button"
                    className="sf-button sf-button--primary"
                    onClick={() =>
                        navigateTo("/products")
                    }
                >
                    Browse products
                </button>
            </div>
        );
    }

    const selectedColor = product.colors.find(
        (color) => color.hex === selectedColorHex,
    ) ?? null;
    const maximumQuantity =
        colorMaximumQuantity(product, selectedColorHex);
    const available =
        isProductAvailable(product) && maximumQuantity > 0;

    const images = selectedColor?.imageUrls.length
        ? selectedColor.imageUrls
        : getProductGallery(product);
    const relatedProducts = [...products]
        .filter((candidate) => candidate.id !== product.id)
        .sort(
            (left, right) =>
                Number(isProductAvailable(right)) -
                Number(isProductAvailable(left)),
        )
        .slice(0, 4);

    return (
        <main className="sf-system-page">
            <section className="sf-container sf-product-detail">
                {settings.showBreadcrumbs && (
                    <div className="sf-breadcrumbs">
                        <button
                            type="button"
                            onClick={() =>
                                navigateTo("/products")
                            }
                        >
                            Products
                        </button>
                        <ChevronRight size={13} />
                        <span>{product.name}</span>
                    </div>
                )}

                <div className="sf-product-detail__grid">
                    <div
                        className={[
                            "sf-product-gallery",
                            settings.galleryLayout ===
                            "stacked"
                                ? "sf-product-gallery--stacked"
                                : "",
                        ].join(" ")}
                    >
                        <div className="sf-product-gallery__main">
                            {activeImage ? (
                                <img
                                    src={activeImage}
                                    alt={product.name}
                                    loading="eager"
                                    decoding="async"
                                />
                            ) : (
                                <span>Product image</span>
                            )}
                        </div>

                        <div className="sf-product-gallery__thumbs">
                            {images.map((image) => (
                                <button
                                    type="button"
                                    key={image}
                                    className={
                                        image === activeImage
                                            ? "is-active"
                                            : ""
                                    }
                                    onClick={() =>
                                        setActiveImage(image)
                                    }
                                >
                                    <img
                                        src={image}
                                        alt=""
                                        loading="lazy"
                                        decoding="async"
                                    />
                                </button>
                            ))}
                        </div>
                    </div>

                    <div className="sf-product-info">
                        <p className="sf-eyebrow">
                            <span />
                            {product.productType === "Digital"
                                ? "Digital product"
                                : product.featured
                                  ? "Featured product"
                                  : "Product"}
                        </p>
                        <h1>{product.name}</h1>
                        <div className="sf-product-info__price">
                            {formatStorefrontMoney(
                                productPriceForColor(product, selectedColorHex),
                                product.currency,
                            )}
                        </div>

                        <p className="sf-product-info__description">
                            {product.description ??
                                "A carefully selected product made for everyday use."}
                        </p>

                        {product.colors.length > 0 && (
                            <fieldset className="mt-5">
                                <legend className="text-sm font-semibold text-current">Color</legend>
                                <div className="mt-3 flex flex-wrap gap-2">
                                    {product.colors.map((color) => (
                                        <button key={color.hex} type="button" onClick={() => {
                                            setSelectedColorHex(color.hex);
                                            setQuantity(1);
                                            if (color.imageUrls[0]) setActiveImage(color.imageUrls[0]);
                                        }} aria-pressed={selectedColorHex === color.hex} aria-disabled={color.stockQuantity <= 0} title={color.name}
                                            className={["flex items-center gap-2 rounded-full border px-3 py-2 text-xs font-medium transition", selectedColorHex === color.hex ? "border-[#D98A16] bg-[#D98A16]/15" : color.stockQuantity <= 0 ? "border-slate-700 bg-slate-900/30 text-slate-400" : "border-slate-600 hover:border-slate-400"].join(" ")}>
                                            {color.imageUrls[0] ? (
                                                <img
                                                    src={color.imageUrls[0]}
                                                    alt=""
                                                    className="h-5 w-5 rounded-full object-cover"
                                                    loading="lazy"
                                                />
                                            ) : null}
                                            {color.name} {color.stockQuantity <= 0 ? `(Out of stock)` : null}
                                        </button>
                                    ))}
                                </div>
                            </fieldset>
                        )}

                        {settings.showStockStatus && (
                            <div className="sf-stock-status">
                                <span />
                                {product.colors.length > 0 && selectedColor
                                    ? selectedColor.stockQuantity <= 0
                                        ? "Out of stock"
                                        : selectedColor.stockQuantity <= 5
                                          ? `Only ${selectedColor.stockQuantity} left`
                                          : "In stock"
                                    : productAvailabilityLabel(product)}
                            </div>
                        )}

                        <div className="sf-product-purchase">
                            <div className="sf-quantity">
                                <button
                                    type="button"
                                    aria-label="Decrease quantity"
                                    onClick={() =>
                                        setQuantity((current) =>
                                            Math.max(
                                                1,
                                                current - 1,
                                            ),
                                        )
                                    }
                                >
                                    <Minus size={16} />
                                </button>
                                <span>{quantity}</span>
                                <button
                                    type="button"
                                    aria-label="Increase quantity"
                                    disabled={
                                        !available ||
                                        quantity >=
                                            maximumQuantity
                                    }
                                    onClick={() =>
                                        setQuantity(
                                            (current) =>
                                                Math.min(
                                                    maximumQuantity,
                                                    current + 1,
                                                ),
                                        )
                                    }
                                >
                                    <Plus size={16} />
                                </button>
                            </div>

                            <button
                                type="button"
                                className="sf-button sf-button--primary sf-product-add"
                                disabled={!available}
                                onClick={() =>
                                    addToCart(
                                        product,
                                        quantity,
                                        selectedColorHex,
                                    )
                                }
                            >
                                <ShoppingBag size={18} />
                                {available
                                    ? "Add to cart"
                                    : "Out of stock"}
                            </button>
                        </div>

                        {settings.showBenefits && (
                            <div className="sf-product-promises">
                                {product.productType === "Digital" ? (
                                    <>
                                        <div>
                                            <LockKeyhole size={18} />
                                            Delivered after payment
                                        </div>
                                        <div>
                                            <ShieldCheck size={18} />
                                            Secure checkout
                                        </div>
                                        <div>
                                            <PackageCheck size={18} />
                                            Code-based delivery
                                        </div>
                                    </>
                                ) : (
                                    <>
                                        <div>
                                            <Truck size={18} />
                                            Tracked delivery
                                        </div>
                                        <div>
                                            <ShieldCheck size={18} />
                                            Secure checkout
                                        </div>
                                        <div>
                                            <PackageCheck size={18} />
                                            Easy returns
                                        </div>
                                    </>
                                )}
                            </div>
                        )}
                    </div>
                </div>
            </section>

            {settings.showRelatedProducts && (
                <section className="sf-container sf-related-preview">
                    <div className="sf-related-preview__heading">
                        <div>
                            <p className="sf-eyebrow">
                                <span />
                                You may also like
                            </p>
                            <h2>Complete the collection</h2>
                        </div>
                        <button
                            type="button"
                            className="sf-text-link"
                            onClick={() =>
                                navigateTo("/products")
                            }
                        >
                            View all products
                            <ArrowRight size={15} />
                        </button>
                    </div>

                    {relatedProducts.length > 0 && (
                        <div
                            className="sf-catalog-grid sf-related-preview__grid"
                            style={{ "--sf-catalog-columns": 4 } as CSSProperties}
                        >
                            {relatedProducts.map((relatedProduct) => {
                                const relatedImage = getPrimaryProductImage(relatedProduct)?.trim() || null;
                                const relatedAvailable = isProductAvailable(relatedProduct);

                                return (
                                    <article
                                        key={relatedProduct.id}
                                        className={["sf-catalog-card", relatedAvailable ? "" : "is-sold-out"].join(" ")}
                                    >
                                        <button
                                            type="button"
                                            className="sf-catalog-card__image"
                                            onClick={() => navigateTo(`/products/${relatedProduct.slug}`)}
                                        >
                                            {relatedImage ? (
                                                <img src={relatedImage} alt={relatedProduct.name} loading="lazy" decoding="async" />
                                            ) : (
                                                <span>Product image</span>
                                            )}
                                            {!relatedAvailable && (
                                                <span className="sf-catalog-card__availability">
                                                    Out of stock
                                                </span>
                                            )}
                                        </button>
                                        <div className="sf-catalog-card__body">
                                            <button type="button" onClick={() => navigateTo(`/products/${relatedProduct.slug}`)}>
                                                <span>{relatedProduct.productType === "Digital" ? "Digital product" : "Product"}</span>
                                                <strong>{relatedProduct.name}</strong>
                                            </button>
                                            <div>
                                                <span>{formatStorefrontMoney(productStartingPrice(relatedProduct), relatedProduct.currency || product.currency)}</span>
                                            </div>
                                        </div>
                                    </article>
                                );
                            })}
                        </div>
                    )}
                </section>
            )}
        </main>
    );
}

export function CartPageView() {
    const {
        cartItems,
        cartSubtotal,
        currency,
        mode,
        updateCartQuantity,
        removeFromCart,
        navigateTo,
    } = useStorefrontRuntime();

    return (
        <main className="sf-system-page sf-cart-page">
            <section className="sf-container sf-cart-page__header">
                <div>
                    <p className="sf-eyebrow">
                        <span />
                        Your selection
                    </p>
                    <h1>Your cart</h1>
                    <p>
                        Review quantities before continuing to
                        secure checkout.
                    </p>
                </div>

                <button
                    type="button"
                    className="sf-text-link"
                    onClick={() => navigateTo("/products")}
                >
                    Continue shopping
                    <ArrowRight size={16} />
                </button>
            </section>

            {cartItems.length === 0 ? (
                <section className="sf-container sf-cart-page__empty">
                    <ShoppingBag size={32} />
                    <h2>Your cart is empty</h2>
                    <p>
                        Browse the collection and add something
                        you love.
                    </p>
                    <button
                        type="button"
                        className="sf-button sf-button--primary"
                        onClick={() => navigateTo("/products")}
                    >
                        Explore products
                        <ArrowRight size={17} />
                    </button>
                </section>
            ) : (
                <section className="sf-container sf-cart-page__layout">
                    <div className="sf-cart-page__items">
                        {cartItems.map((item) => {
                            const maximum =
                                productMaximumQuantity(
                                    item.product,
                                );
                            const colorMaximum =
                                colorMaximumQuantity(
                                    item.product,
                                    item.colorHex,
                                );
                            const quantityForProduct = cartItems
                                .filter(
                                    (cartItem) =>
                                        cartItem.product.id ===
                                        item.product.id,
                                )
                                .reduce(
                                    (total, cartItem) =>
                                        total + cartItem.quantity,
                                    0,
                                );
                            const productImage =
                                (item.colorImageUrl ??
                                    getPrimaryProductImage(
                                        item.product,
                                    ))?.trim() || null;

                            return (
                                <article
                                    key={`${item.product.id}:${item.colorHex ?? "default"}`}
                                    className="sf-cart-line"
                                >
                                    <button
                                        type="button"
                                        className="sf-cart-line__image"
                                        onClick={() =>
                                            navigateTo(
                                                `/products/${item.product.slug}`,
                                            )
                                        }
                                    >
                                        {productImage ? (
                                            <img
                                                src={productImage}
                                                alt={
                                                    item.product.name
                                                }
                                                loading="lazy"
                                                decoding="async"
                                            />
                                        ) : (
                                            <ShoppingBag
                                                size={24}
                                            />
                                        )}
                                    </button>

                                    <div className="sf-cart-line__content">
                                        <span>
                                            {item.product.productType === "Digital"
                                                ? "Digital product"
                                                : item.product.featured
                                                  ? "Featured"
                                                  : "Product"}
                                        </span>
                                        <strong>
                                            {item.product.name}
                                        </strong>
                                        {item.colorName ? (
                                            <small>
                                                {`Color: ${item.colorName}`}
                                            </small>
                                        ) : null}
                                        <small>
                                            {formatStorefrontMoney(
                                                productPriceForColor(item.product, item.colorHex),
                                                item.product.currency ||
                                                    currency,
                                            )}
                                        </small>

                                        <div className="sf-cart-line__actions">
                                            <div className="sf-quantity-control">
                                                <button
                                                    type="button"
                                                    aria-label="Decrease quantity"
                                                    onClick={() =>
                                                        updateCartQuantity(
                                                            item.product.id,
                                                            item.quantity -
                                                                1,
                                                            item.colorHex,
                                                        )
                                                    }
                                                >
                                                    <Minus
                                                        size={14}
                                                    />
                                                </button>
                                                <span>
                                                    {item.quantity}
                                                </span>
                                                <button
                                                    type="button"
                                                    aria-label="Increase quantity"
                                                    disabled={
                                                        quantityForProduct >= maximum ||
                                                        item.quantity >= colorMaximum
                                                    }
                                                    onClick={() =>
                                                        updateCartQuantity(
                                                            item.product.id,
                                                            item.quantity +
                                                                1,
                                                            item.colorHex,
                                                        )
                                                    }
                                                >
                                                    <Plus
                                                        size={14}
                                                    />
                                                </button>
                                            </div>

                                            <button
                                                type="button"
                                                className="sf-cart-line__remove"
                                                onClick={() =>
                                                    removeFromCart(
                                                        item.product.id,
                                                        item.colorHex,
                                                    )
                                                }
                                            >
                                                Remove
                                            </button>
                                        </div>
                                    </div>

                                    <div className="sf-cart-line__footer">
                                        <span>
                                            Line total
                                        </span>
                                        <strong>
                                            {formatStorefrontMoney(
                                                productPriceForColor(item.product, item.colorHex) *
                                                    item.quantity,
                                                item.product.currency ||
                                                    currency,
                                            )}
                                        </strong>
                                    </div>
                                </article>
                            );
                        })}
                    </div>

                    <aside className="sf-cart-summary">
                        <p className="sf-eyebrow">
                            <span />
                            Order summary
                        </p>
                        <div>
                            <span>Subtotal</span>
                            <strong>
                                {formatStorefrontMoney(
                                    cartSubtotal,
                                    currency,
                                )}
                            </strong>
                        </div>
                        <div>
                            <span>Delivery</span>
                            <span>
                                Calculated at checkout
                            </span>
                        </div>
                        <div className="sf-cart-summary__total">
                            <span>Estimated total</span>
                            <strong>
                                {formatStorefrontMoney(
                                    cartSubtotal,
                                    currency,
                                )}
                            </strong>
                        </div>
                        <button
                            type="button"
                            className="sf-button sf-button--primary sf-button--wide"
                            onClick={() =>
                                navigateTo("/checkout")
                            }
                        >
                            Continue to checkout
                            <ArrowRight size={17} />
                        </button>
                        <p>
                            {mode === "public"
                                ? "Prices, stock and delivery are verified by the backend during checkout."
                                : "Preview cart. No order or payment is created in the editor."}
                        </p>
                    </aside>
                </section>
            )}
        </main>
    );
}

export function ContactDetailsView({
    settings,
}: {
    settings: StorefrontContactSettings;
}) {
    const [submitted, setSubmitted] =
        useState(false);

    return (
        <section className="sf-section sf-contact-section">
            <div className="sf-container sf-contact-grid">
                <div className="sf-contact-card">
                    <p className="sf-eyebrow">
                        <span />
                        Contact details
                    </p>
                    <h2>We would be happy to help.</h2>
                    <p>
                        Reach out using the details below or
                        send a message through the form.
                    </p>

                    <dl>
                        <div>
                            <dt>Email</dt>
                            <dd>{settings.email}</dd>
                        </div>
                        <div>
                            <dt>Phone</dt>
                            <dd>
                                {settings.phone ||
                                    "Add your phone number"}
                            </dd>
                        </div>
                        <div>
                            <dt>Address</dt>
                            <dd>
                                {settings.address ||
                                    "Add your business address"}
                            </dd>
                        </div>
                        <div>
                            <dt>Hours</dt>
                            <dd>
                                {settings.openingHours}
                            </dd>
                        </div>
                    </dl>
                </div>

                {settings.showContactForm && (
                    <form
                        className="sf-contact-form"
                        onSubmit={(event) => {
                            event.preventDefault();
                            setSubmitted(true);
                        }}
                    >
                        {submitted ? (
                            <div className="sf-contact-success">
                                <Check size={26} />
                                <h3>Message prepared</h3>
                                <p>
                                    In the live store this will
                                    be sent securely to the
                                    merchant.
                                </p>
                                <button
                                    type="button"
                                    className="sf-button sf-button--ghost"
                                    onClick={() =>
                                        setSubmitted(false)
                                    }
                                >
                                    Send another
                                </button>
                            </div>
                        ) : (
                            <>
                                <div className="sf-form-row">
                                    <label>
                                        Name
                                        <input
                                            required
                                            placeholder="Your name"
                                        />
                                    </label>
                                    <label>
                                        Email
                                        <input
                                            required
                                            type="email"
                                            placeholder="you@example.com"
                                        />
                                    </label>
                                </div>
                                <label>
                                    Subject
                                    <input
                                        required
                                        placeholder="How can we help?"
                                    />
                                </label>
                                <label>
                                    Message
                                    <textarea
                                        required
                                        rows={6}
                                        placeholder="Tell us what you need help with"
                                    />
                                </label>
                                <button
                                    type="submit"
                                    className="sf-button sf-button--primary"
                                >
                                    Send message
                                    <ArrowRight size={16} />
                                </button>
                            </>
                        )}
                    </form>
                )}
            </div>
        </section>
    );
}

function normalizeLibyanPhone(value: string): string {
    let digits = value.replace(/\D/g, "");

    if (digits.startsWith("218")) {
        digits = digits.slice(3);
    }
    if (digits.startsWith("0")) {
        digits = digits.slice(1);
    }

    return digits.slice(0, 10);
}

function libyanPhoneForRequest(value: string): string | null {
    const localNumber = normalizeLibyanPhone(value);
    return localNumber ? `+218${localNumber}` : null;
}

export function CheckoutPageView() {
    const {
        merchantSlug,
        cartItems,
        cartSubtotal,
        currency,
        clearCart,
        navigateTo,
        mode,
    } = useStorefrontRuntime();

    const [customerFirstName, setCustomerFirstName] = useState("");
    const [customerLastName, setCustomerLastName] = useState("");
    const [customerEmail, setCustomerEmail] = useState("");
    const [customerPhone, setCustomerPhone] = useState("");
    const [notes, setNotes] = useState("");
    const [shippingOptions, setShippingOptions] =
        useState<PublicShippingOptions | null>(null);
    const [shippingLoading, setShippingLoading] =
        useState(mode === "public");
    const [shippingError, setShippingError] =
        useState<string | null>(null);
    const [destinationCity, setDestinationCity] =
        useState("");
    const [destinationAreaValue, setDestinationAreaValue] =
        useState("");
    const [destinationAddress, setDestinationAddress] =
        useState("");
    const [destinationGoogleMapsUrl, setDestinationGoogleMapsUrl] =
        useState("");
    const [shippingQuote, setShippingQuote] =
        useState<PublicShippingQuote | null>(null);
    const [quoteLoading, setQuoteLoading] = useState(false);
    const [quoteError, setQuoteError] =
        useState<string | null>(null);

    const [paymentOptions, setPaymentOptions] =
        useState<PublicPaymentOptions | null>(null);
    const [paymentLoading, setPaymentLoading] =
        useState(mode === "public");
    const [paymentError, setPaymentError] =
        useState<string | null>(null);
    const [paymentMethod, setPaymentMethod] =
        useState<PublicPaymentMethod>("Cash");
    const [bankDetailsCopied, setBankDetailsCopied] =
        useState(false);
    // Legacy state remains harmless for bookmarked pre-proof checkout forms;
    // new orders always use the post-order receipt step instead.
    const [bankTransferProof, setBankTransferProof] = useState<File | null>(null);
    const [bankTransferProofError, setBankTransferProofError] = useState<string | null>(null);
    const [submitting, setSubmitting] = useState(false);
    const [redirecting, setRedirecting] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const checkoutSubmissionInFlight = useRef(false);
    const checkoutIdempotencyKey = useRef<string | null>(null);

    const physicalCartItems = useMemo(
        () => cartItems.filter((item) => item.product.productType !== "Digital"),
        [cartItems],
    );
    const containsDigitalProducts = useMemo(
        () => cartItems.some((item) => item.product.productType === "Digital"),
        [cartItems],
    );
    const hasPhysicalProducts = physicalCartItems.length > 0;

    useEffect(() => {
        let cancelled = false;

        if (mode !== "public") {
            setShippingLoading(false);
            setShippingOptions(null);
            setShippingError(null);
            return () => {
                cancelled = true;
            };
        }

        setShippingLoading(true);
        setShippingError(null);

        void getPublicShippingOptions(merchantSlug)
            .then((options) => {
                if (!cancelled) {
                    setShippingOptions(options);
                }
            })
            .catch(() => {
                if (!cancelled) {
                    setShippingOptions(null);
                    setShippingError(
                        "Delivery locations could not be loaded. Refresh the page and try again.",
                    );
                }
            })
            .finally(() => {
                if (!cancelled) {
                    setShippingLoading(false);
                }
            });

        return () => {
            cancelled = true;
        };
    }, [merchantSlug, mode]);

    useEffect(() => {
        let cancelled = false;

        if (mode !== "public") {
            setPaymentLoading(false);
            setPaymentOptions({
                cashEnabled: true,
                bankTransferEnabled: true,
                bankName: "Demo bank",
                accountHolderName: "Demo merchant",
                accountNumber: "000000000",
                iban: null,
                transferInstructions: null,
                ezonePayEnabled: false,
                ezonePayMethods: [],
                currency,
            });
            return () => {
                cancelled = true;
            };
        }

        setPaymentLoading(true);
        setPaymentError(null);

        void getPublicPaymentOptions(merchantSlug)
            .then((options) => {
                if (cancelled) {
                    return;
                }
                setPaymentOptions(options);
                setPaymentMethod(
                    containsDigitalProducts
                        ? options.bankTransferEnabled
                            ? "BankTransfer"
                            : "EzonePay"
                        : options.cashEnabled
                          ? "Cash"
                          : options.bankTransferEnabled
                            ? "BankTransfer"
                            : "EzonePay",
                );
            })
            .catch(() => {
                if (!cancelled) {
                    setPaymentOptions(null);
                    setPaymentError(
                        "Payment methods could not be loaded. Refresh the page and try again.",
                    );
                }
            })
            .finally(() => {
                if (!cancelled) {
                    setPaymentLoading(false);
                }
            });

        return () => {
            cancelled = true;
        };
    }, [currency, merchantSlug, mode, containsDigitalProducts]);

    const deliveryEnabled = hasPhysicalProducts && shippingOptions?.enabled === true;

    const selectedCityOption = useMemo(
        () =>
            shippingOptions?.cities.find(
                (option) => option.city === destinationCity,
            ) ?? null,
        [destinationCity, shippingOptions],
    );

    const selectedAreaOption = useMemo(
        () =>
            selectedCityOption?.areas.find(
                (option) =>
                    shippingAreaValue(option) ===
                    destinationAreaValue,
            ) ?? null,
        [destinationAreaValue, selectedCityOption],
    );

    useEffect(() => {
        let cancelled = false;
        let requestNumber = 0;

        if (
            mode !== "public" ||
            !deliveryEnabled ||
            !destinationCity ||
            !selectedAreaOption ||
            cartItems.length === 0
        ) {
            setShippingQuote(null);
            setQuoteLoading(false);
            setQuoteError(null);
            return () => {
                cancelled = true;
            };
        }

        setShippingQuote(null);
        setQuoteError(null);
        setQuoteLoading(true);

        const timeout = window.setTimeout(() => {
            requestNumber += 1;
            const currentRequest = requestNumber;

            void getPublicShippingQuote(merchantSlug, {
                destinationBranchId:
                    selectedAreaOption.branchId,
                destinationCity,
                destinationArea: selectedAreaOption.area,
                destinationAddress: null,
                items: physicalCartItems.map((item) => ({
                    productId: item.product.id,
                    quantity: item.quantity,
                })),
            })
                .then((quote) => {
                    if (
                        !cancelled &&
                        currentRequest === requestNumber
                    ) {
                        setShippingQuote(quote);
                    }
                })
                .catch((exception: unknown) => {
                    if (
                        !cancelled &&
                        currentRequest === requestNumber
                    ) {
                        setQuoteError(
                            publicShippingQuoteError(
                                exception,
                            ),
                        );
                    }
                })
                .finally(() => {
                    if (
                        !cancelled &&
                        currentRequest === requestNumber
                    ) {
                        setQuoteLoading(false);
                    }
                });
        }, 350);

        return () => {
            cancelled = true;
            window.clearTimeout(timeout);
        };
    }, [
        physicalCartItems,
        deliveryEnabled,
        destinationCity,
        merchantSlug,
        mode,
        selectedAreaOption,
    ]);

    const customerShippingAmount =
        shippingQuote?.customerShippingAmount ?? 0;
    const checkoutTotal =
        cartSubtotal + customerShippingAmount;

    async function copyBankDetails() {
        if (!paymentOptions?.bankTransferEnabled) {
            return;
        }

        const lines = [
            `Bank: ${paymentOptions.bankName}`,
            `Account holder: ${paymentOptions.accountHolderName}`,
            paymentOptions.accountNumber
                ? `Account number: ${paymentOptions.accountNumber}`
                : null,
            paymentOptions.iban
                ? `IBAN: ${paymentOptions.iban}`
                : null,
            `Amount: ${formatStorefrontMoney(
                cartSubtotal,
                paymentOptions.currency || currency,
            )}`,
            `Delivery due in cash: ${formatStorefrontMoney(
                customerShippingAmount,
                paymentOptions.currency || currency,
            )}`,
            `Customer: ${`${customerFirstName.trim()} ${customerLastName.trim()}`.trim() || "Store customer"}`,
            containsDigitalProducts
                ? "Payment note: After transferring, upload the successful transfer receipt to this order for merchant approval."
                : "Payment note: After transferring, send the payment receipt to the merchant through WhatsApp.",
        ].filter((line): line is string => Boolean(line));

        const value = lines.join("\n");

        try {
            if (navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(value);
            } else {
                const textarea = document.createElement("textarea");
                textarea.value = value;
                textarea.style.position = "fixed";
                textarea.style.opacity = "0";
                document.body.appendChild(textarea);
                textarea.select();
                document.execCommand("copy");
                textarea.remove();
            }
            setBankDetailsCopied(true);
            window.setTimeout(() => setBankDetailsCopied(false), 2_000);
        } catch {
            setError(
                "Bank details could not be copied. Select and copy them manually.",
            );
        }
    }

    async function submitOrder(
        event: FormEvent<HTMLFormElement>,
    ) {
        event.preventDefault();

        if (mode !== "public") {
            navigateTo("/checkout/success");
            return;
        }
        if (submitting || checkoutSubmissionInFlight.current) {
            return;
        }
        if (!customerFirstName.trim() || !customerLastName.trim()) {
            setError(
                "First name and last name are required.",
            );
            return;
        }
        if (!paymentOptions || paymentLoading || paymentError) {
            setError(
                "Wait for payment methods to load before placing the order.",
            );
            return;
        }
        if (containsDigitalProducts && paymentMethod === "Cash") {
            setError(
                "Cash on delivery is not available when the cart contains a digital product.",
            );
            return;
        }
        if (
            containsDigitalProducts &&
            !paymentOptions.bankTransferEnabled &&
            !paymentOptions.ezonePayEnabled
        ) {
            setError(
                "This store has not enabled a payment method that can be used for digital products.",
            );
            return;
        }
        if (
            (paymentMethod === "Cash" &&
                !paymentOptions.cashEnabled) ||
            (paymentMethod === "BankTransfer" &&
                !paymentOptions.bankTransferEnabled) ||
            (paymentMethod === "EzonePay" &&
                !paymentOptions.ezonePayEnabled)
        ) {
            setError(
                "The selected payment method is not available.",
            );
            return;
        }
        if (!libyanPhoneForRequest(customerPhone)) {
            setError(
                "Enter a valid Libyan phone number.",
            );
            return;
        }

        if (deliveryEnabled) {
            if (!destinationCity || !selectedAreaOption) {
                setError(
                    "Select a delivery city and area.",
                );
                return;
            }
            if (!shippingQuote || quoteLoading || quoteError) {
                setError(
                    "Wait for the delivery price to be calculated before placing the order.",
                );
                return;
            }
        }

        if (paymentMethod === "BankTransfer" && bankTransferProof !== null) {
            const proofError = paymentProofFileError(bankTransferProof);
            if (proofError) {
                setError(proofError);
                return;
            }
        }

        const requestIdempotencyKey = checkoutIdempotencyKey.current ?? crypto.randomUUID();
        checkoutIdempotencyKey.current = requestIdempotencyKey;
        checkoutSubmissionInFlight.current = true;
        setSubmitting(true);
        setError(null);

        try {
            const order = await createPublicStorefrontOrder(
                merchantSlug,
                {
                    customerName: `${customerFirstName.trim()} ${customerLastName.trim()}`,
                    customerEmail: customerEmail.trim(),
                    customerPhone:
                        libyanPhoneForRequest(customerPhone),
                    destinationBranchId: deliveryEnabled
                        ? selectedAreaOption?.branchId ?? null
                        : null,
                    destinationCity: deliveryEnabled
                        ? destinationCity
                        : null,
                    destinationArea: deliveryEnabled
                        ? selectedAreaOption?.area ?? null
                        : null,
                    destinationAddress: deliveryEnabled
                        ? destinationAddress.trim() || null
                        : null,
                    destinationGoogleMapsUrl: deliveryEnabled
                        ? destinationGoogleMapsUrl.trim() || null
                        : null,
                    notes: notes.trim() || null,
                    paymentMethod,
                    items: cartItems.map((item) => ({
                        productId: item.product.id,
                        quantity: item.quantity,
                        colorHex: item.colorHex,
                    })),
                },
                requestIdempotencyKey,
            );

            storeLastPublicOrder(merchantSlug, order);

            if (paymentMethod === "EzonePay") {
                if (!order.paymentRedirectUrl || !order.paymentStatusToken) {
                    throw new Error(
                        "A secure card payment page could not be opened.",
                    );
                }
                setRedirecting(true);
                window.setTimeout(() => {
                    clearCart();
                    window.location.assign(order.paymentRedirectUrl!);
                }, 0);
                return;
            }

            const accessFragment = order.orderAccessToken
                ? `#${new URLSearchParams({ access: order.orderAccessToken }).toString()}`
                : "";
            const orderSuccessUrl = `/store/${encodeURIComponent(
                merchantSlug,
            )}/checkout/success?orderId=${order.id}${accessFragment}`;
            setRedirecting(true);
            window.setTimeout(() => {
                clearCart();
                window.location.assign(orderSuccessUrl);
            }, 0);
        } catch (exception) {
            // A definitive client/provider response starts a new checkout
            // attempt. Keep the key for transport/server failures so retrying
            // can recover the already-created order instead of duplicating it.
            if (exception instanceof ApiError && exception.status > 0 && exception.status < 500) {
                checkoutIdempotencyKey.current = null;
            }
            setError(
                exception instanceof Error
                    ? exception.message
                    : "The order could not be created.",
            );
        } finally {
            checkoutSubmissionInFlight.current = false;
            setSubmitting(false);
        }
    }

    if (redirecting) {
        return (
            <main className="sf-checkout-page">
                <section className="sf-container sf-cart-page__empty" role="status" aria-live="polite">
                    <LoaderCircle size={30} className="sf-spin" />
                    <h2>Preparing your order</h2>
                    <p>Please wait while we take you to the next step.</p>
                </section>
            </main>
        );
    }

    if (cartItems.length === 0) {
        return (
            <main className="sf-checkout-page">
                <section className="sf-container sf-cart-page__empty">
                    <ShoppingBag size={32} />
                    <h2>Your cart is empty</h2>
                    <p>
                        Add at least one product before starting checkout.
                    </p>
                    <button
                        type="button"
                        className="sf-button sf-button--primary"
                        onClick={() => navigateTo("/products")}
                    >
                        Browse products
                        <ArrowRight size={17} />
                    </button>
                </section>
            </main>
        );
    }

    const paymentStep = deliveryEnabled ? 3 : 2;
    const noteStep = deliveryEnabled ? 4 : 3;

    return (
        <main className="sf-checkout-page">
            <div className="sf-container sf-checkout-grid">
                <form
                    className="sf-checkout-form"
                    onSubmit={submitOrder}
                >
                    <button
                        type="button"
                        className="sf-back-link"
                        onClick={() => navigateTo("/cart")}
                    >
                        <ArrowLeft size={15} />
                        Return to cart
                    </button>

                    <p className="sf-eyebrow">
                        <span />
                        Secure checkout
                    </p>
                    <h1>Place your order</h1>
                    <p className="sf-checkout-intro">
                        {mode === "public"
                            ? "Enter your details, choose a payment method and review the final delivery price."
                            : "This preview uses the real cart but does not create an order."}
                    </p>

                <aside className="sf-order-summary sf-order-summary--mobile">
                    <div className="sf-order-summary__title">
                        <ShoppingBag size={18} />
                        Order summary
                    </div>
                    <div className="sf-order-items">
                        {cartItems.map((item) => {
                            const image =
                                (item.colorImageUrl ??
                                    getPrimaryProductImage(
                                        item.product,
                                    ))?.trim() || null;
                            return (
                                <div
                                    key={`${item.product.id}:${item.colorHex ?? "default"}`}
                                    className="sf-order-item"
                                >
                                    <div>
                                        {image ? (
                                            <img
                                                src={image}
                                                alt=""
                                                loading="lazy"
                                                decoding="async"
                                            />
                                        ) : (
                                            <ShoppingBag size={20} />
                                        )}
                                    </div>
                                    <span>
                                        <strong>
                                            {item.product.name}
                                        </strong>
                                        {item.colorName ? (
                                            <small>
                                                {`Color: ${item.colorName}`}
                                            </small>
                                        ) : null}
                                        Quantity{" "}
                                        {item.quantity}
                                    </span>
                                    <strong>
                                        {formatStorefrontMoney(
                                            productPriceForColor(item.product, item.colorHex) *
                                                item.quantity,
                                            item.product.currency ||
                                                currency,
                                        )}
                                    </strong>
                                </div>
                            );
                        })}
                    </div>
                    <dl className="sf-order-summary__totals">
                        <div>
                            <dt>Subtotal</dt>
                            <dd>
                                {formatStorefrontMoney(
                                    cartSubtotal,
                                    currency,
                                )}
                            </dd>
                        </div>
                        {hasPhysicalProducts && (
                            <div>
                                <dt>Delivery</dt>
                                <dd>
                                    {quoteLoading
                                        ? "Calculating..."
                                        : deliveryEnabled
                                          ? shippingQuote
                                              ? formatStorefrontMoney(
                                                    customerShippingAmount,
                                                    shippingQuote.currency ||
                                                        currency,
                                                )
                                              : "Select city and area"
                                          : formatStorefrontMoney(
                                                0,
                                                currency,
                                            )}
                                </dd>
                            </div>
                        )}
                        <div className="sf-order-summary__total">
                            <dt>Order total</dt>
                            <dd>
                                {formatStorefrontMoney(
                                    checkoutTotal,
                                    shippingQuote?.currency ||
                                        paymentOptions?.currency ||
                                        currency,
                                )}
                            </dd>
                        </div>
                    </dl>

                    <section
                        className={`sf-payment-breakdown ${
                            paymentMethod === "Cash"
                                ? "sf-payment-breakdown--cash"
                                : "sf-payment-breakdown--split"
                        }`}
                        aria-label="Payment breakdown"
                    >
                        <div className="sf-payment-breakdown__heading">
                            <strong>
                                {paymentMethod === "Cash"
                                    ? "Pay everything on delivery"
                                    : hasPhysicalProducts
                                      ? "Payment split"
                                      : "Digital payment"}
                            </strong>
                            <span>
                                {paymentMethod === "Cash"
                                    ? "Products and delivery are paid in cash to the courier."
                                    : hasPhysicalProducts
                                      ? "Pay for products now. Pay the delivery fee in cash when the order arrives."
                                      : "Pay for the digital products now. Your codes are delivered after payment is confirmed."}
                            </span>
                        </div>

                        {paymentMethod === "Cash" ? (
                            <div className="sf-payment-breakdown__row sf-payment-breakdown__row--primary">
                                <span>
                                    <strong>
                                        Cash to courier
                                    </strong>
                                    <small>
                                        Products + delivery
                                    </small>
                                </span>
                                <strong className="sf-payment-breakdown__amount">
                                    {formatStorefrontMoney(
                                        checkoutTotal,
                                        shippingQuote?.currency ||
                                            paymentOptions?.currency ||
                                            currency,
                                    )}
                                </strong>
                            </div>
                        ) : (
                            <div className="sf-payment-breakdown__rows">
                                <div className="sf-payment-breakdown__row sf-payment-breakdown__row--primary">
                                    <span>
                                        <strong>
                                            Products
                                        </strong>
                                        <small>
                                            {paymentMethod === "EzonePay"
                                                ? "Pay now by card"
                                                : "Pay now by bank transfer"}
                                        </small>
                                    </span>
                                    <strong className="sf-payment-breakdown__amount">
                                        {formatStorefrontMoney(
                                            cartSubtotal,
                                            shippingQuote?.currency ||
                                                paymentOptions?.currency ||
                                                currency,
                                        )}
                                    </strong>
                                </div>
                                {hasPhysicalProducts && (
                                    <div className="sf-payment-breakdown__row">
                                        <span>
                                            <strong>
                                                Delivery
                                            </strong>
                                            <small>
                                                Pay in cash on delivery
                                            </small>
                                        </span>
                                        <strong className="sf-payment-breakdown__amount">
                                            {formatStorefrontMoney(
                                                customerShippingAmount,
                                                shippingQuote?.currency ||
                                                    paymentOptions?.currency ||
                                                    currency,
                                            )}
                                        </strong>
                                    </div>
                                )}
                            </div>
                        )}
                    </section>
                </aside>

                    <div className="sf-checkout-block">
                        <div className="sf-checkout-block__heading">
                            <span>1</span>
                            Customer details
                        </div>
                        <div className="sf-form-row">
                            <label>
                                First name
                                <input
                                    required
                                    value={customerFirstName}
                                    onChange={(event) =>
                                        setCustomerFirstName(
                                            event.target.value,
                                        )
                                    }
                                    maxLength={80}
                                    autoComplete="given-name"
                                />
                            </label>
                            <label>
                                Last name
                                <input
                                    required
                                    value={customerLastName}
                                    onChange={(event) =>
                                        setCustomerLastName(
                                            event.target.value,
                                        )
                                    }
                                    maxLength={80}
                                    autoComplete="family-name"
                                />
                            </label>
                        </div>
                        <div className="sf-form-row">
                            <label>
                                Email
                                <input
                                    required
                                    type="email"
                                    value={customerEmail}
                                    onChange={(event) =>
                                        setCustomerEmail(
                                            event.target.value,
                                        )
                                    }
                                    maxLength={254}
                                    autoComplete="email"
                                />
                            </label>
                            <label>
                                Phone number
                                <div className="sf-phone-field" dir="ltr">
                                    <span className="sf-phone-prefix">+218</span>
                                    <input
                                        required
                                        type="tel"
                                        inputMode="numeric"
                                        value={customerPhone}
                                        onChange={(event) =>
                                            setCustomerPhone(
                                                normalizeLibyanPhone(
                                                    event.target.value,
                                                ),
                                            )
                                        }
                                        placeholder="91 234 5678"
                                        maxLength={10}
                                        autoComplete="tel-national"
                                        aria-label="Libyan phone number without country code"
                                    />
                                </div>
                            </label>
                        </div>
                    </div>

                    {deliveryEnabled && (
                        <div className="sf-checkout-block">
                            <div className="sf-checkout-block__heading">
                                <span>2</span>
                                Delivery destination
                            </div>
                            <div className="sf-form-row">
                                <label>
                                    City
                                    <select
                                        required
                                        value={destinationCity}
                                        onChange={(event) => {
                                            setDestinationCity(
                                                event.target.value,
                                            );
                                            setDestinationAreaValue(
                                                "",
                                            );
                                        }}
                                    >
                                        <option value="">
                                            Select city
                                        </option>
                                        {shippingOptions?.cities.map(
                                            (option) => (
                                                <option
                                                    key={option.city}
                                                    value={option.city}
                                                >
                                                    {option.city}
                                                </option>
                                            ),
                                        )}
                                    </select>
                                </label>
                                <label>
                                    Area
                                    <select
                                        required
                                        disabled={!selectedCityOption}
                                        value={destinationAreaValue}
                                        onChange={(event) =>
                                            setDestinationAreaValue(
                                                event.target.value,
                                            )
                                        }
                                    >
                                        <option value="">
                                            {selectedCityOption
                                                ? "Select area"
                                                : "Select a city first"}
                                        </option>
                                        {selectedCityOption?.areas.map(
                                            (option) => (
                                                <option
                                                    key={shippingAreaValue(
                                                        option,
                                                    )}
                                                    value={shippingAreaValue(
                                                        option,
                                                    )}
                                                >
                                                    {option.area}
                                                </option>
                                            ),
                                        )}
                                    </select>
                                </label>
                            </div>
                            <label>
                                Detailed address or nearby landmark
                                <textarea
                                    value={destinationAddress}
                                    onChange={(event) =>
                                        setDestinationAddress(
                                            event.target.value,
                                        )
                                    }
                                    rows={3}
                                    maxLength={500}
                                    autoComplete="street-address"
                                />
                            </label>
                            <label>
                                Google Maps location link (optional)
                                <input
                                    type="url"
                                    value={destinationGoogleMapsUrl}
                                    onChange={(event) =>
                                        setDestinationGoogleMapsUrl(event.target.value)
                                    }
                                    maxLength={2048}
                                    inputMode="url"
                                    placeholder="https://maps.google.com/..."
                                />
                                <small>
                                    Paste a full Google Maps link for a more precise delivery location.
                                </small>
                            </label>
                        </div>
                    )}

                    <div className="sf-checkout-block">
                        <div className="sf-checkout-block__heading">
                            <span>{paymentStep}</span>
                            Payment method
                        </div>

                        {containsDigitalProducts && (
                            <div className="sf-digital-checkout-note">
                                <LockKeyhole size={17} />
                                <div>
                                    <strong>Digital delivery after payment</strong>
                                    <p>{hasPhysicalProducts
                                            ? "Your digital codes are revealed after product payment is confirmed. Physical items continue through normal delivery."
                                            : "Your digital codes are revealed securely after payment is confirmed. No shipping address or delivery fee is required."}</p>
                                </div>
                            </div>
                        )}

                        {
                            containsDigitalProducts &&
                            !paymentLoading &&
                            paymentOptions &&
                            !paymentOptions.bankTransferEnabled &&
                            !paymentOptions.ezonePayEnabled && (
                                <div className="sf-checkout-error">
                                    Digital products are unavailable for checkout because the merchant has not enabled bank transfer or card payment.
                                </div>
                            )
                        }

                        {paymentLoading ? (
                            <div className="sf-payment-loading">
                                <LoaderCircle
                                    size={18}
                                    className="sf-spin"
                                />
                                Loading payment methods...
                            </div>
                        ) : (
                            <div className="sf-payment-methods">
                                {paymentOptions?.cashEnabled && !containsDigitalProducts && (
                                    <button
                                        type="button"
                                        className={`sf-payment-method ${
                                            paymentMethod === "Cash"
                                                ? "is-selected"
                                                : ""
                                        }`}
                                        onClick={() => {
                                            setPaymentMethod("Cash");
                                        }}
                                    >
                                        <Banknote size={20} />
                                        <span>
                                            <strong>
                                                Cash on delivery
                                            </strong>
                                            <small>
                                                Pay when the order is delivered.
                                            </small>
                                        </span>
                                        {paymentMethod === "Cash" && (
                                            <Check size={18} />
                                        )}
                                    </button>
                                )}

                                {paymentOptions?.bankTransferEnabled && (
                                    <button
                                        type="button"
                                        className={`sf-payment-method ${
                                            paymentMethod ===
                                            "BankTransfer"
                                                ? "is-selected"
                                                : ""
                                        }`}
                                        onClick={() =>
                                            setPaymentMethod(
                                                "BankTransfer",
                                            )
                                        }
                                    >
                                        <Landmark size={20} />
                                        <span>
                                            <strong>
                                                Bank transfer
                                            </strong>
                                            <small>
                                                {containsDigitalProducts
                                                    ? "Transfer the product total, then upload the successful transfer receipt to this order for approval."
                                                    : "Transfer the product total and send the receipt through WhatsApp. Delivery is paid in cash."}
                                            </small>
                                        </span>
                                        {paymentMethod ===
                                            "BankTransfer" && (
                                            <Check size={18} />
                                        )}
                                    </button>
                                )}

                                {paymentOptions?.ezonePayEnabled && (
                                    <button
                                        type="button"
                                        className={`sf-payment-method ${
                                            paymentMethod === "EzonePay"
                                                ? "is-selected"
                                                : ""
                                        }`}
                                        onClick={() =>
                                            setPaymentMethod("EzonePay")
                                        }
                                    >
                                        <CreditCard size={20} />
                                        <span>
                                            <strong>
                                                Pay via banking services
                                            </strong>
                                            <small>
                                                Pay for products securely via banking services. Delivery is paid in cash upon arrival.
                                            </small>
                                        </span>
                                        {paymentMethod === "EzonePay" && (
                                            <Check size={18} />
                                        )}
                                    </button>
                                )}
                            </div>
                        )}

                        {paymentMethod === "BankTransfer" &&
                            paymentOptions?.bankTransferEnabled && (
                                <div className="sf-bank-transfer-panel">
                                    <div className="sf-bank-transfer-toolbar">
                                        <p className="sf-bank-transfer-total">
                                            Transfer exactly
                                            <strong>
                                                {formatStorefrontMoney(
                                                    cartSubtotal,
                                                    paymentOptions.currency ||
                                                        currency,
                                                )}
                                            </strong>
                                        </p>
                                        <button
                                            type="button"
                                            className="sf-copy-bank-details"
                                            onClick={() => void copyBankDetails()}
                                        >
                                            <Copy size={16} />
                                            {bankDetailsCopied
                                                ? "Bank details copied"
                                                : "Copy all bank details"}
                                        </button>
                                    </div>

                                    <div className="sf-bank-transfer-message">
                                        <Landmark size={18} />
                                        <p>
                                            <strong>
                                                Pay by bank transfer
                                            </strong>
                                            <span>
                                                {containsDigitalProducts
                                                    ? "Transfer the product total shown above using your banking app. Upload the successful receipt to this order for merchant approval."
                                                    : "Transfer the product total shown above using your banking app. Upload the successful receipt for merchant approval. Delivery is paid separately in cash when the order arrives."}
                                            </span>
                                        </p>
                                    </div>

                                    <dl className="sf-bank-details">
                                        <div>
                                            <dt>
                                                Bank name
                                            </dt>
                                            <dd>
                                                {
                                                    paymentOptions.bankName
                                                }
                                            </dd>
                                        </div>
                                        <div>
                                            <dt>
                                                Account holder
                                            </dt>
                                            <dd>
                                                {
                                                    paymentOptions.accountHolderName
                                                }
                                            </dd>
                                        </div>
                                        {paymentOptions.accountNumber && (
                                            <div>
                                                <dt>
                                                    Account number
                                                </dt>
                                                <dd>
                                                    {
                                                        paymentOptions.accountNumber
                                                    }
                                                </dd>
                                            </div>
                                        )}
                                        {paymentOptions.iban && (
                                            <div>
                                                <dt>IBAN</dt>
                                                <dd>
                                                    {paymentOptions.iban}
                                                </dd>
                                            </div>
                                        )}
                                    </dl>

                                    {bankTransferProof !== null && (
                                        <div className="sf-payment-proof-upload">
                                            <div className="sf-payment-proof-upload__header">
                                                <ImageUp size={18} />
                                                <div>
                                                    <strong>Payment proof</strong>
                                                    <span>
                                                        Upload the successful bank transfer receipt now, or add it from the order confirmation page. The merchant must review it before your order is released.
                                                    </span>
                                                </div>
                                            </div>
                                            <label className="sf-payment-proof-upload__picker">
                                                <input
                                                    type="file"
                                                    accept="image/jpeg,image/png"
                                                    onChange={(event) => {
                                                        const file = event.target.files?.[0] ?? null;
                                                        const validationError = paymentProofFileError(file);
                                                        setBankTransferProof(validationError ? null : file);
                                                        setBankTransferProofError(
                                                            validationError
                                                                ? validationError
                                                                : null,
                                                        );
                                                    }}
                                                />
                                                <ImageUp size={16} />
                                                <span>
                                                    {bankTransferProof
                                                        ? bankTransferProof.name
                                                        : "Choose receipt image"}
                                                </span>
                                            </label>
                                            {bankTransferProofError && (
                                                <p className="sf-payment-proof-upload__error">{bankTransferProofError}</p>
                                            )}
                                            <small>JPG or PNG, maximum 5 MB. Uploading before placing the order is optional.</small>
                                        </div>
                                    )}

                                </div>
                            )}
                    </div>

                    <div className="sf-checkout-block">
                        <div className="sf-checkout-block__heading">
                            <span>{noteStep}</span>
                            Order note
                        </div>
                        <label>
                            Notes for this order
                            <textarea
                                value={notes}
                                onChange={(event) =>
                                    setNotes(event.target.value)
                                }
                                rows={4}
                                maxLength={2000}
                                placeholder="Optional instructions for this order"
                            />
                        </label>
                    </div>

                    {[shippingError, quoteError, paymentError, error]
                        .filter(Boolean)
                        .map((message) => (
                            <div
                                key={message}
                                className="sf-checkout-error"
                            >
                                {message}
                            </div>
                        ))}

                    <button
                        type="submit"
                        className="sf-button sf-button--primary sf-button--wide"
                        disabled={
                            submitting ||
                            shippingLoading ||
                            paymentLoading ||
                            shippingError !== null ||
                            paymentError !== null ||
                            !paymentOptions ||
                            (deliveryEnabled &&
                                (quoteLoading ||
                                    quoteError !== null ||
                                    shippingQuote === null))
                        }
                    >
                        {submitting ? (
                            <LoaderCircle
                                size={17}
                                className="sf-spin"
                            />
                        ) : (
                            <LockKeyhole size={17} />
                        )}
                        {mode === "public"
                            ? submitting
                                ? "Creating order..."
                                : paymentMethod === "EzonePay"
                                  ? "Continue to banking payment"
                                  : "Place order"
                            : "Preview confirmation"}
                    </button>

                    <p className="sf-checkout-connection-note">
                        {paymentMethod === "BankTransfer"
                            ? containsDigitalProducts
                                ? "Transfer the product total only, then upload the successful receipt to this order. Digital delivery is released after merchant approval."
                                : "Transfer the product total only, then upload the successful receipt for merchant approval. Delivery is paid in cash when the order arrives."
                            : paymentMethod === "EzonePay"
                              ? "You will be redirected to a secure card payment page for the products. Delivery remains payable in cash."
                              : "The product total and delivery fee are paid in cash when the order arrives."}
                    </p>
                </form>

                <aside className="sf-order-summary sf-order-summary--desktop">
                    <div className="sf-order-summary__title">
                        <ShoppingBag size={18} />
                        Order summary
                    </div>
                    <div className="sf-order-items">
                        {cartItems.map((item) => {
                            const image =
                                (item.colorImageUrl ??
                                    getPrimaryProductImage(
                                        item.product,
                                    ))?.trim() || null;
                            return (
                                <div
                                    key={`${item.product.id}:${item.colorHex ?? "default"}`}
                                    className="sf-order-item"
                                >
                                    <div>
                                        {image ? (
                                            <img
                                                src={image}
                                                alt=""
                                                loading="lazy"
                                                decoding="async"
                                            />
                                        ) : (
                                            <ShoppingBag size={20} />
                                        )}
                                    </div>
                                    <span>
                                        <strong>
                                            {item.product.name}
                                        </strong>
                                        {item.colorName ? (
                                            <small>
                                                {`Color: ${item.colorName}`}
                                            </small>
                                        ) : null}
                                        Quantity{" "}
                                        {item.quantity}
                                    </span>
                                    <strong>
                                        {formatStorefrontMoney(
                                            productPriceForColor(item.product, item.colorHex) *
                                                item.quantity,
                                            item.product.currency ||
                                                currency,
                                        )}
                                    </strong>
                                </div>
                            );
                        })}
                    </div>
                    <dl className="sf-order-summary__totals">
                        <div>
                            <dt>Subtotal</dt>
                            <dd>
                                {formatStorefrontMoney(
                                    cartSubtotal,
                                    currency,
                                )}
                            </dd>
                        </div>
                        {hasPhysicalProducts && (
                            <div>
                                <dt>Delivery</dt>
                                <dd>
                                    {quoteLoading
                                        ? "Calculating..."
                                        : deliveryEnabled
                                          ? shippingQuote
                                              ? formatStorefrontMoney(
                                                    customerShippingAmount,
                                                    shippingQuote.currency ||
                                                        currency,
                                                )
                                              : "Select city and area"
                                          : formatStorefrontMoney(
                                                0,
                                                currency,
                                            )}
                                </dd>
                            </div>
                        )}
                        <div className="sf-order-summary__total">
                            <dt>Order total</dt>
                            <dd>
                                {formatStorefrontMoney(
                                    checkoutTotal,
                                    shippingQuote?.currency ||
                                        paymentOptions?.currency ||
                                        currency,
                                )}
                            </dd>
                        </div>
                    </dl>

                    <section
                        className={`sf-payment-breakdown ${
                            paymentMethod === "Cash"
                                ? "sf-payment-breakdown--cash"
                                : "sf-payment-breakdown--split"
                        }`}
                        aria-label="Payment breakdown"
                    >
                        <div className="sf-payment-breakdown__heading">
                            <strong>
                                {paymentMethod === "Cash"
                                    ? "Pay everything on delivery"
                                    : hasPhysicalProducts
                                      ? "Payment split"
                                      : "Digital payment"}
                            </strong>
                            <span>
                                {paymentMethod === "Cash"
                                    ? "Products and delivery are paid in cash to the courier."
                                    : hasPhysicalProducts
                                      ? "Pay for products now. Pay the delivery fee in cash when the order arrives."
                                      : "Pay for the digital products now. Your codes are delivered after payment is confirmed."}
                            </span>
                        </div>

                        {paymentMethod === "Cash" ? (
                            <div className="sf-payment-breakdown__row sf-payment-breakdown__row--primary">
                                <span>
                                    <strong>
                                        Cash to courier
                                    </strong>
                                    <small>
                                        Products + delivery
                                    </small>
                                </span>
                                <strong className="sf-payment-breakdown__amount">
                                    {formatStorefrontMoney(
                                        checkoutTotal,
                                        shippingQuote?.currency ||
                                            paymentOptions?.currency ||
                                            currency,
                                    )}
                                </strong>
                            </div>
                        ) : (
                            <div className="sf-payment-breakdown__rows">
                                <div className="sf-payment-breakdown__row sf-payment-breakdown__row--primary">
                                    <span>
                                        <strong>
                                            Products
                                        </strong>
                                        <small>
                                            {paymentMethod === "EzonePay"
                                                ? "Pay now by card"
                                                : "Pay now by bank transfer"}
                                        </small>
                                    </span>
                                    <strong className="sf-payment-breakdown__amount">
                                        {formatStorefrontMoney(
                                            cartSubtotal,
                                            shippingQuote?.currency ||
                                                paymentOptions?.currency ||
                                                currency,
                                        )}
                                    </strong>
                                </div>
                                {hasPhysicalProducts && (
                                    <div className="sf-payment-breakdown__row">
                                        <span>
                                            <strong>
                                                Delivery
                                            </strong>
                                            <small>
                                                Pay in cash on delivery
                                            </small>
                                        </span>
                                        <strong className="sf-payment-breakdown__amount">
                                            {formatStorefrontMoney(
                                                customerShippingAmount,
                                                shippingQuote?.currency ||
                                                    paymentOptions?.currency ||
                                                    currency,
                                            )}
                                        </strong>
                                    </div>
                                )}
                            </div>
                        )}
                    </section>
                </aside>
            </div>
        </main>
    );
}

export function CheckoutSuccessView() {
    const {
        merchantName,
        merchantSlug,
        merchantPhone,
        mode,
        navigateTo,
    } = useStorefrontRuntime();

    const searchParams =
        typeof window !== "undefined"
            ? new URLSearchParams(window.location.search)
            : new URLSearchParams();
    const requestedOrderId = searchParams.get("orderId");
    const hashParams =
        typeof window !== "undefined"
            ? new URLSearchParams(window.location.hash.replace(/^#/, ""))
            : new URLSearchParams();
    const urlOrderAccessToken = hashParams.get("access");
    const urlPaymentToken = hashParams.get("paymentToken");

    const [order, setOrder] = useState<PublicOrder | null>(() =>
        mode === "public"
            ? getLastPublicOrder(merchantSlug)
            : null,
    );
    const [checkingPayment, setCheckingPayment] = useState(false);
    const [paymentCheckError, setPaymentCheckError] =
        useState<string | null>(null);
    const [digitalDeliveries, setDigitalDeliveries] =
        useState<PublicDigitalDelivery[]>([]);
    const [copiedDigitalCode, setCopiedDigitalCode] =
        useState<string | null>(null);
    const [revealedDigitalCodes, setRevealedDigitalCodes] =
        useState<Record<string, boolean>>({});
    const [postOrderPaymentProof, setPostOrderPaymentProof] =
        useState<File | null>(null);
    const [postOrderPaymentProofError, setPostOrderPaymentProofError] =
        useState<string | null>(null);
    const [uploadingPaymentProof, setUploadingPaymentProof] =
        useState(false);
    const [paymentProofUploadNotice, setPaymentProofUploadNotice] =
        useState<string | null>(null);
    const [secureOrderLinkCopied, setSecureOrderLinkCopied] =
        useState(false);
    const [orderAccessRecoveryFailed, setOrderAccessRecoveryFailed] =
        useState(false);
    const [digitalRevealToken, setDigitalRevealToken] = useState<string | null>(null);
    const [digitalVerificationCode, setDigitalVerificationCode] = useState("");
    const [digitalVerificationSent, setDigitalVerificationSent] = useState(false);
    const [digitalVerificationBusy, setDigitalVerificationBusy] = useState(false);
    const [digitalVerificationError, setDigitalVerificationError] = useState<string | null>(null);

    const validOrder =
        order && requestedOrderId === order.id.toString()
            ? order
            : null;
    const ezoneOrder =
        validOrder != null &&
        isEzonePayPaymentMethod(validOrder.paymentMethod);
    const paymentToken =
        urlPaymentToken || validOrder?.paymentStatusToken || null;
    const requestedOrderIdNumber =
        requestedOrderId && /^\d+$/.test(requestedOrderId)
            ? Number(requestedOrderId)
            : null;
    const orderAccessToken =
        urlOrderAccessToken || validOrder?.orderAccessToken || null;
    const orderAccessOrderId =
        validOrder?.id ?? requestedOrderIdNumber;

    useEffect(() => {
        if (
            mode !== "public" ||
            !validOrder?.orderAccessToken ||
            urlOrderAccessToken ||
            typeof window === "undefined"
        ) {
            return;
        }
        const fragment = new URLSearchParams();
        fragment.set("access", validOrder.orderAccessToken);
        if (urlPaymentToken) fragment.set("paymentToken", urlPaymentToken);
        window.history.replaceState(
            window.history.state,
            "",
            `${window.location.pathname}${window.location.search}#${fragment.toString()}`,
        );
    }, [mode, urlOrderAccessToken, validOrder?.orderAccessToken]);

    useEffect(() => {
        if (
            mode !== "public" ||
            !validOrder ||
            !ezoneOrder ||
            !paymentToken
        ) {
            return;
        }

        const statusToken = paymentToken;
        const statusOrderId = validOrder.id;
        let cancelled = false;
        let timeoutId: number | null = null;
        let attempts = 0;
        const maximumAttempts = 24;

        async function checkPayment() {
            if (cancelled) return;
            setCheckingPayment(true);

            try {
                const status = await getPublicEzonePayStatus(
                    merchantSlug,
                    statusOrderId,
                    statusToken,
                );
                if (cancelled) return;

                setPaymentCheckError(null);
                setOrder((current) => {
                    if (!current || current.id !== status.orderId) {
                        return current;
                    }
                    const updated: PublicOrder = {
                        ...current,
                        paymentStatus: status.paymentStatus,
                        orderStatus: status.orderStatus,
                        amountDueNow: status.amountPaidOnline,
                        cashDueOnDelivery: status.cashDueOnDelivery,
                    };
                    storeLastPublicOrder(merchantSlug, updated);
                    return updated;
                });

                const terminal = [
                    "Paid",
                    "Failed",
                    "Expired",
                    "Cancelled",
                    "VerificationRequired",
                ].includes(status.providerStatus);

                if (!terminal && attempts < maximumAttempts) {
                    attempts += 1;
                    timeoutId = window.setTimeout(checkPayment, attempts < 6 ? 3_000 : 10_000);
                } else if (!terminal) {
                    setPaymentCheckError(
                        "Payment confirmation is taking longer than expected. The merchant can reconcile it from the dashboard.",
                    );
                }
            } catch (exception) {
                if (cancelled) return;
                attempts += 1;
                if (attempts < maximumAttempts) {
                    timeoutId = window.setTimeout(checkPayment, 10_000);
                } else {
                    setPaymentCheckError(
                        exception instanceof Error
                            ? exception.message
                            : "Payment status could not be checked.",
                    );
                }
            } finally {
                if (!cancelled) setCheckingPayment(false);
            }
        }

        void checkPayment();

        return () => {
            cancelled = true;
            if (timeoutId !== null) {
                window.clearTimeout(timeoutId);
            }
        };
    }, [
        ezoneOrder,
        merchantSlug,
        mode,
        paymentToken,
        requestedOrderId,
        validOrder?.id,
    ]);

    useEffect(() => {
        if (
            mode !== "public" ||
            !orderAccessToken ||
            !orderAccessOrderId
        ) {
            return;
        }

        const orderId = orderAccessOrderId;
        const accessToken = orderAccessToken;
        const recoveringMissingOrder = !validOrder;
        const waitingForBankTransfer =
            validOrder?.paymentMethod === "BankTransfer" &&
            !["Paid", "Failed", "Cancelled", "Refunded"].includes(validOrder.paymentStatus);
        let cancelled = false;
        let timeoutId: number | null = null;
        let attempts = 0;
        const maximumAttempts = recoveringMissingOrder
            ? 3
            : 36;
        const normalRefreshDelay = waitingForBankTransfer ? 15_000 : 10_000;

        async function refreshOrderAccess() {
            if (typeof document !== "undefined" && document.visibilityState === "hidden") {
                timeoutId = window.setTimeout(refreshOrderAccess, 30_000);
                return;
            }
            try {
                const access = await getPublicOrderAccess(
                    merchantSlug,
                    orderId,
                    accessToken,
                    digitalRevealToken,
                );
                if (cancelled) return;

                setOrderAccessRecoveryFailed(false);
                setDigitalDeliveries(access.digitalDeliveries);
                setOrder((current) => {
                    const recovered: PublicOrder = {
                        ...access.order,
                        orderStatus: access.orderStatus,
                        paymentStatus: access.paymentStatus,
                        orderAccessToken: accessToken,
                        paymentStatusToken:
                            current?.paymentStatusToken ??
                            urlPaymentToken ??
                            access.order.paymentStatusToken,
                    };
                    storeLastPublicOrder(merchantSlug, recovered);
                    return recovered;
                });

                const terminalPayment = [
                    "Paid",
                    "Failed",
                    "Cancelled",
                    "Refunded",
                ].includes(access.paymentStatus);
                if (!terminalPayment && attempts < maximumAttempts) {
                    attempts += 1;
                    timeoutId = window.setTimeout(refreshOrderAccess, normalRefreshDelay);
                }
            } catch {
                if (cancelled) return;
                attempts += 1;
                if (attempts < maximumAttempts) {
                    timeoutId = window.setTimeout(refreshOrderAccess, 15_000);
                } else if (recoveringMissingOrder) {
                    setOrderAccessRecoveryFailed(true);
                }
            }
        }

        void refreshOrderAccess();
        return () => {
            cancelled = true;
            if (timeoutId !== null) window.clearTimeout(timeoutId);
        };
    }, [
        merchantSlug,
        mode,
        orderAccessOrderId,
        orderAccessToken,
        digitalRevealToken,
        urlPaymentToken,
        validOrder?.id,
    ]);

    async function copySecureOrderLink() {
        if (!orderAccessToken || typeof window === "undefined") {
            return;
        }

        const url = new URL(window.location.href);
        url.hash = new URLSearchParams({ access: orderAccessToken }).toString();
        const value = url.toString();

        try {
            if (navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(value);
            } else {
                const textarea = document.createElement("textarea");
                textarea.value = value;
                textarea.style.position = "fixed";
                textarea.style.opacity = "0";
                document.body.appendChild(textarea);
                textarea.select();
                document.execCommand("copy");
                textarea.remove();
            }
            setSecureOrderLinkCopied(true);
            window.setTimeout(() => setSecureOrderLinkCopied(false), 2_000);
        } catch {
            // The page still remains the secure recovery location even if clipboard access is blocked.
        }
    }

    async function uploadDigitalBankTransferProof() {
        if (!validOrder || !orderAccessToken || !postOrderPaymentProof || uploadingPaymentProof) {
            return;
        }

        const validationError = paymentProofFileError(postOrderPaymentProof);
        if (validationError) {
            setPostOrderPaymentProofError(
                validationError,
            );
            return;
        }

        setUploadingPaymentProof(true);
        setPostOrderPaymentProofError(null);
        setPaymentProofUploadNotice(null);
        try {
            const access = await submitPublicOrderPaymentProof(
                merchantSlug,
                validOrder.id,
                orderAccessToken,
                postOrderPaymentProof,
            );
            setDigitalDeliveries(access.digitalDeliveries);
            const updatedOrder: PublicOrder = {
                ...access.order,
                orderStatus: access.orderStatus,
                paymentStatus: access.paymentStatus,
                orderAccessToken,
                paymentStatusToken:
                    validOrder.paymentStatusToken ??
                    access.order.paymentStatusToken,
            };
            storeLastPublicOrder(merchantSlug, updatedOrder);
            setOrder(updatedOrder);
            setPostOrderPaymentProof(null);
            setPaymentProofUploadNotice(
                "Payment proof uploaded. The merchant can now review the transfer. This page will update automatically after approval.",
            );
        } catch (exception) {
            setPostOrderPaymentProofError(
                exception instanceof Error
                    ? exception.message
                    : "The payment proof could not be uploaded.",
            );
        } finally {
            setUploadingPaymentProof(false);
        }
    }

    async function requestDigitalDeliveryVerification() {
        if (!validOrder || !orderAccessToken || digitalVerificationBusy) return;
        setDigitalVerificationBusy(true);
        setDigitalVerificationError(null);
        try {
            await requestPublicDigitalDeliveryOtp(merchantSlug, validOrder.id, orderAccessToken);
            setDigitalVerificationSent(true);
        } catch (exception) {
            setDigitalVerificationError(exception instanceof Error ? exception.message : "We could not send a verification code.");
        } finally {
            setDigitalVerificationBusy(false);
        }
    }

    async function verifyDigitalDeliveryVerification() {
        if (!validOrder || !orderAccessToken || digitalVerificationBusy) return;
        setDigitalVerificationBusy(true);
        setDigitalVerificationError(null);
        try {
            const verification = await verifyPublicDigitalDeliveryOtp(
                merchantSlug, validOrder.id, orderAccessToken, digitalVerificationCode,
            );
            const access = await getPublicOrderAccess(
                merchantSlug, validOrder.id, orderAccessToken, verification.revealToken,
            );
            setDigitalRevealToken(verification.revealToken);
            setDigitalDeliveries(access.digitalDeliveries);
            setDigitalVerificationCode("");
        } catch (exception) {
            setDigitalVerificationError(exception instanceof Error ? exception.message : "The verification code could not be confirmed.");
        } finally {
            setDigitalVerificationBusy(false);
        }
    }

    if (
        mode === "public" &&
        !validOrder &&
        orderAccessToken &&
        orderAccessOrderId &&
        !orderAccessRecoveryFailed
    ) {
        return (
            <main className="sf-success-page">
                <div className="sf-success-card">
                    <div className="sf-success-icon">
                        <LoaderCircle className="animate-spin" size={30} />
                    </div>
                    <p className="sf-eyebrow">
                        <span />
                        Loading order
                    </p>
                    <h1>Opening your receipt...</h1>
                    <p>
                        Your secure order link is being verified.
                    </p>
                </div>
            </main>
        );
    }

    if (mode === "public" && !validOrder) {
        return (
            <main className="sf-success-page">
                <div className="sf-success-card">
                    <div className="sf-success-icon">
                        <ShieldCheck size={30} />
                    </div>
                    <p className="sf-eyebrow">
                        <span />
                        Order unavailable
                    </p>
                    <h1>No recent order was found.</h1>
                    <p>
                        Return to the store and place an order from your cart.
                    </p>
                    <button
                        type="button"
                        className="sf-button sf-button--primary"
                        onClick={() => navigateTo("/products")}
                    >
                        Browse products
                        <ArrowRight size={16} />
                    </button>
                </div>
            </main>
        );
    }

    const whatsappPhone = normalizeWhatsAppPhone(merchantPhone);

    function sendOrderToWhatsApp(orderToSend: PublicOrder) {
        if (!whatsappPhone) {
            window.alert(
                "The merchant WhatsApp number is not configured.",
            );
            return;
        }

        const message = whatsAppOrderMessage(orderToSend);
        const whatsappUrl = `https://wa.me/${whatsappPhone}?text=${encodeURIComponent(message)}`;
        const opened = window.open(
            whatsappUrl,
            "_blank",
            "noopener,noreferrer",
        );

        if (!opened) {
            window.location.assign(whatsappUrl);
        }
    }

    if (validOrder) {
        const bankTransferOrder =
            isBankTransferPaymentMethod(validOrder.paymentMethod) ||
            validOrder.paymentStatus === "AwaitingReview";
        const ezonePayOrder =
            isEzonePayPaymentMethod(validOrder.paymentMethod);
        const paymentPaid = validOrder.paymentStatus === "Paid";
        const digitalItems = validOrder.items.filter(
            (item) => item.productType === "Digital",
        );
        const hasDigitalItems = digitalItems.length > 0;
        const hasPhysicalItems = validOrder.items.some(
            (item) => item.productType !== "Digital",
        );
        const paymentFailed = [
            "Failed",
            "Cancelled",
            "Refunded",
        ].includes(validOrder.paymentStatus);
        const digitalDeliveriesByProduct = new Map(
            digitalDeliveries.map((delivery) => [delivery.productId, delivery]),
        );
        const effectiveOrderStatus =
            paymentPaid && hasDigitalItems && !hasPhysicalItems
                ? "Completed"
                : validOrder.orderStatus;

        const confirmationText = bankTransferOrder
            ? paymentPaid
                ? hasDigitalItems && !hasPhysicalItems
                          ? "Your bank transfer was approved. Your digital codes are ready below."
                          : hasDigitalItems
                            ? "Your bank transfer was approved. Your digital codes are ready and the physical items will continue through delivery."
                            : "Your bank transfer was approved and the order can now be prepared."
                : hasDigitalItems
                  ? validOrder.paymentProofSubmitted
                      ? "Your payment receipt was submitted and is waiting for merchant approval. Keep this page open or revisit your secure order link; your code will appear here after approval."
                      : "Your order was created. Upload the successful bank transfer receipt below so the merchant can approve the payment and release your digital code."
                  : "Transfer the product total only. The merchant will verify the transfer before preparing the order. Delivery is paid separately in cash when the order arrives."
            : ezonePayOrder
              ? paymentPaid
                  ? hasDigitalItems && !hasPhysicalItems
                            ? "Your card payment was confirmed. Your digital order is complete."
                            : hasDigitalItems
                              ? "Your card payment was confirmed. Your digital products are ready and the physical items will continue through delivery."
                              : "Your card payment was confirmed. The delivery fee remains payable in cash when the order arrives."
                  : paymentFailed
                    ? "The card payment was not completed. This order will not be prepared unless the payment is resolved."
                    : hasDigitalItems && !hasPhysicalItems
                              ? "We are confirming your card payment. Your secure digital delivery is already prepared below and the codes will unlock after confirmation."
                              : "We are confirming your card payment. Do not pay again while this check is in progress. Delivery will be paid in cash."
              : "Your order was created. The product total and delivery fee are payable in cash when the order arrives.";

        const successTitle = ezonePayOrder && !paymentPaid
            ? "Confirming your payment"
            : paymentFailed
              ? "Payment needs attention"
              : hasDigitalItems && !hasPhysicalItems && paymentPaid
                ? "Your order is complete"
                : "Thank you for your order";

        const paymentStatusLabel = validOrder.paymentStatus;

        return (
            <main className="sf-success-page">
                <div className="sf-success-card sf-success-card--order">
                    <header className="sf-success-hero">
                        <div
                            className={[
                                "sf-success-icon",
                                paymentFailed ? "sf-success-icon--warning" : "",
                                ezonePayOrder && !paymentPaid && !paymentFailed
                                    ? "sf-success-icon--pending"
                                    : "",
                            ].filter(Boolean).join(" ")}
                        >
                            {ezonePayOrder && !paymentPaid && !paymentFailed ? (
                                <LoaderCircle className="sf-spin" size={28} />
                            ) : paymentFailed ? (
                                <ShieldCheck size={28} />
                            ) : (
                                <Check size={28} />
                            )}
                        </div>
                        <div className="sf-success-hero__copy">
                            <p className="sf-eyebrow">
                                <span />
                                Order received
                            </p>
                            <h1>{successTitle}</h1>
                            <p>{confirmationText}</p>
                        </div>
                    </header>

                    <div className="sf-success-statusbar">
                        <span
                            className={[
                                "sf-success-status",
                                paymentPaid
                                    ? "sf-success-status--paid"
                                    : paymentFailed
                                      ? "sf-success-status--failed"
                                      : "sf-success-status--pending",
                            ].join(" ")}
                        >
                            <ShieldCheck size={15} />
                            {paymentPaid
                                ? "Payment confirmed"
                                : paymentFailed
                                  ? "Payment failed"
                                  : bankTransferOrder
                                    ? validOrder.paymentProofSubmitted
                                        ? "Awaiting merchant approval"
                                        : "Payment proof required"
                                    : "Payment is being confirmed"}
                        </span>
                        <span className="sf-success-order-number">
                            Order #{validOrder.id}
                        </span>
                    </div>

                    {checkingPayment && ezonePayOrder && !paymentPaid && (
                        <div className="sf-success-progress">
                            <LoaderCircle className="sf-spin" size={16} />
                            <span>Checking card payment...</span>
                        </div>
                    )}
                    {paymentCheckError && (
                        <div className="sf-checkout-error">
                            {paymentCheckError}
                        </div>
                    )}

                    <section className="sf-success-summary" aria-label="Order summary">
                        <div className="sf-success-summary__heading">
                            <div>
                                <span>Order summary</span>
                                <strong>Keep your order reference for support.</strong>
                            </div>
                            <span className="sf-success-payment-state">{paymentStatusLabel}</span>
                        </div>
                        <div className="sf-success-summary__grid">
                            <div className="sf-success-metric">
                                <span>Products total</span>
                                <strong><bdi dir="ltr">{formatStorefrontMoney(validOrder.subtotal, validOrder.currency)}</bdi></strong>
                            </div>
                            <div className="sf-success-metric">
                                <span>Delivery</span>
                                <strong>
                                    {validOrder.shippingAmount > 0 ? (
                                        <bdi dir="ltr">{formatStorefrontMoney(validOrder.shippingAmount, validOrder.currency)}</bdi>
                                    ) : (
                                        "No delivery fee"
                                    )}
                                </strong>
                                {validOrder.cashDueOnDelivery > 0 && (
                                    <small>Cash on delivery</small>
                                )}
                            </div>
                            <div className="sf-success-metric sf-success-metric--total">
                                <span>Order total</span>
                                <strong><bdi dir="ltr">{formatStorefrontMoney(validOrder.totalAmount, validOrder.currency)}</bdi></strong>
                            </div>
                        </div>
                    </section>

                    {bankTransferOrder && !paymentPaid && (
                        <section className="sf-post-order-proof">
                            <div className="sf-post-order-proof__heading">
                                <ImageUp size={19} />
                                <div>
                                    <strong>Bank transfer payment proof</strong>
                                    <p>
                                        {validOrder.paymentProofSubmitted
                                            ? "Your payment proof was submitted. The merchant will verify the transfer before releasing your order. This page refreshes automatically after approval."
                                            : "Upload an image showing the successful transfer. The merchant cannot approve this bank-transfer order until a payment proof is attached."}
                                    </p>
                                </div>
                            </div>

                            {validOrder.paymentProofSubmitted ? (
                                <div className="sf-post-order-proof__submitted">
                                    <CheckCircle2 size={17} />
                                    <span>Payment proof submitted, awaiting merchant approval</span>
                                </div>
                            ) : (
                                <div className="sf-post-order-proof__form">
                                    <label>
                                        <input
                                            type="file"
                                            accept="image/jpeg,image/png"
                                            disabled={uploadingPaymentProof}
                                            onChange={(event) => {
                                                const file = event.target.files?.[0] ?? null;
                                                const validationError = paymentProofFileError(file);
                                                setPostOrderPaymentProof(validationError ? null : file);
                                                setPostOrderPaymentProofError(
                                                    validationError
                                                        ? validationError
                                                        : null,
                                                );
                                            }}
                                        />
                                        <ImageUp size={17} />
                                        <span>
                                            {postOrderPaymentProof
                                                ? postOrderPaymentProof.name
                                                : "Choose receipt image"}
                                        </span>
                                    </label>
                                    <button
                                        type="button"
                                        className="sf-button sf-button--secondary"
                                        disabled={!postOrderPaymentProof || uploadingPaymentProof}
                                        onClick={() => void uploadDigitalBankTransferProof()}
                                    >
                                        {uploadingPaymentProof ? (
                                            <LoaderCircle size={16} className="sf-spin" />
                                        ) : (
                                            <ImageUp size={16} />
                                        )}
                                        {uploadingPaymentProof
                                            ? "Uploading..."
                                            : "Upload payment proof"}
                                    </button>
                                    <small>JPG or PNG, maximum 5 MB</small>
                                </div>
                            )}

                            {orderAccessToken && (
                                <div className="sf-post-order-proof__secure-link">
                                    <div>
                                        <strong>Keep your secure order link</strong>
                                        <span>
                                            You can reopen this link later. After the merchant approves the transfer, your digital code will be available here.
                                        </span>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => void copySecureOrderLink()}
                                    >
                                        <Copy size={15} />
                                        {secureOrderLinkCopied
                                            ? "Link copied"
                                            : "Copy secure link"}
                                    </button>
                                </div>
                            )}

                            {postOrderPaymentProofError && (
                                <div className="sf-checkout-error">{postOrderPaymentProofError}</div>
                            )}
                            {paymentProofUploadNotice && (
                                <div className="sf-post-order-proof__notice">{paymentProofUploadNotice}</div>
                            )}
                        </section>
                    )}

                    {hasDigitalItems && (
                        <section className="sf-digital-delivery">
                            <div className="sf-digital-delivery__heading">
                                <LockKeyhole size={19} />
                                <div>
                                    <strong>Secure digital delivery</strong>
                                    <p>
                                        {paymentPaid
                                            ? "Your codes are ready. Codes stay hidden until you choose to reveal them."
                                            : "This section is ready now. Your codes will become available after payment confirmation."}
                                    </p>
                                </div>
                            </div>

                            {paymentPaid && digitalDeliveries.length === 0 && (
                                <div className="sf-digital-verification">
                                    <strong>Verify your email to reveal your codes</strong>
                                    <p>We will send a one-time code to the email address used for this order. The code is never shown in the email link.</p>
                                    {!digitalVerificationSent ? (
                                        <button
                                            type="button"
                                            className="sf-button sf-button--secondary"
                                            disabled={digitalVerificationBusy || !orderAccessToken}
                                            onClick={() => void requestDigitalDeliveryVerification()}
                                        >
                                            {digitalVerificationBusy ? <LoaderCircle size={16} className="sf-spin" /> : <ShieldCheck size={16} />}
                                            Email me a verification code
                                        </button>
                                    ) : (
                                        <>
                                            <label>
                                                <span>Six-digit verification code</span>
                                                <input
                                                    inputMode="numeric"
                                                    autoComplete="one-time-code"
                                                    maxLength={6}
                                                    value={digitalVerificationCode}
                                                    onChange={(event) => setDigitalVerificationCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
                                                    placeholder="Enter code"
                                                />
                                            </label>
                                            <button
                                                type="button"
                                                className="sf-button sf-button--secondary"
                                                disabled={digitalVerificationBusy || digitalVerificationCode.length !== 6}
                                                onClick={() => void verifyDigitalDeliveryVerification()}
                                            >
                                                {digitalVerificationBusy ? <LoaderCircle size={16} className="sf-spin" /> : <LockKeyhole size={16} />}
                                                Verify and reveal codes
                                            </button>
                                            <button
                                                type="button"
                                                className="sf-button sf-button--ghost"
                                                disabled={digitalVerificationBusy}
                                                onClick={() => void requestDigitalDeliveryVerification()}
                                            >
                                                Send another code
                                            </button>
                                        </>
                                    )}
                                    {digitalVerificationError && <div className="sf-checkout-error">{digitalVerificationError}</div>}
                                </div>
                            )}

                            <div className="sf-digital-delivery__products">
                                {digitalItems.map((item) => {
                                    const delivery = digitalDeliveriesByProduct.get(item.productId);
                                    const instructions = delivery?.instructions ?? item.digitalInstructions;

                                    return (
                                        <article key={item.productId} className="sf-digital-delivery__product">
                                            <div className="sf-digital-delivery__product-heading">
                                                <div>
                                                    <h3>{item.productName}</h3>
                                                    <span>
                                                        {`${item.quantity} ${item.quantity === 1 ? "code" : "codes"}`}
                                                    </span>
                                                </div>
                                                <span className={paymentPaid ? "is-ready" : "is-waiting"}>
                                                    {paymentPaid
                                                        ? delivery?.codes?.length
                                                            ? "Ready"
                                                            : "Preparing"
                                                        : "Waiting for payment"}
                                                </span>
                                            </div>

                                            <div className="sf-digital-delivery__codes">
                                                {Array.from({ length: item.quantity }, (_, index) => {
                                                    const code = delivery?.codes?.[index] ?? null;
                                                    const revealKey = `${item.productId}:${index}`;
                                                    const revealed = Boolean(revealedDigitalCodes[revealKey]);

                                                    return (
                                                        <div key={revealKey} className="sf-digital-code">
                                                            <div className={[
                                                                "sf-digital-code__value",
                                                                code && revealed ? "is-revealed" : "is-hidden",
                                                            ].join(" ")}>
                                                                {code ? (
                                                                    revealed ? (
                                                                        <code dir="ltr">{code}</code>
                                                                    ) : (
                                                                        <span aria-label="Code hidden">••••••••••••••••</span>
                                                                    )
                                                                ) : (
                                                                    <span className="sf-digital-code__loading">
                                                                        {paymentPaid ? (
                                                                            <>
                                                                                <LoaderCircle className="sf-spin" size={14} />
                                                                                Preparing code...
                                                                            </>
                                                                        ) : (
                                                                            <>
                                                                                <LockKeyhole size={14} />
                                                                                Available after payment confirmation
                                                                            </>
                                                                        )}
                                                                    </span>
                                                                )}
                                                            </div>

                                                            {code && (
                                                                <div className="sf-digital-code__actions">
                                                                    <button
                                                                        type="button"
                                                                        onClick={() =>
                                                                            setRevealedDigitalCodes((current) => ({
                                                                                ...current,
                                                                                [revealKey]: !revealed,
                                                                            }))
                                                                        }
                                                                    >
                                                                        {revealed ? <EyeOff size={15} /> : <Eye size={15} />}
                                                                        {revealed
                                                                            ? "Hide code"
                                                                            : "Show code"}
                                                                    </button>
                                                                    {revealed && (
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => {
                                                                                void navigator.clipboard?.writeText(code).then(() => {
                                                                                    setCopiedDigitalCode(code);
                                                                                    window.setTimeout(() => setCopiedDigitalCode(null), 1_500);
                                                                                });
                                                                            }}
                                                                        >
                                                                            <Copy size={15} />
                                                                            {copiedDigitalCode === code
                                                                                ? "Copied"
                                                                                : "Copy"}
                                                                        </button>
                                                                    )}
                                                                </div>
                                                            )}
                                                        </div>
                                                    );
                                                })}
                                            </div>

                                            {instructions && (
                                                <div className="sf-digital-delivery__instructions">
                                                    <strong>Redemption instructions</strong>
                                                    <p>{instructions}</p>
                                                </div>
                                            )}
                                        </article>
                                    );
                                })}
                            </div>
                        </section>
                    )}

                    <div className="sf-success-actions">
                        {orderAccessToken && (
                            <button
                                type="button"
                                className="sf-button sf-button--secondary"
                                onClick={() => void copySecureOrderLink()}
                            >
                                <Copy size={16} />
                                {secureOrderLinkCopied
                                    ? "Secure link copied"
                                    : "Copy secure order link"}
                            </button>
                        )}
                        <button
                            type="button"
                            className="sf-button sf-button--primary"
                            onClick={() => navigateTo("/products")}
                        >
                            Continue shopping
                            <ArrowRight size={16} />
                        </button>
                        <button
                            type="button"
                            className="sf-button sf-button--secondary"
                            onClick={() => {
                                const opened = printOrderReceipt(
                                    {
                                        storeName: merchantName,
                                        orderId: validOrder.id,
                                        createdAt: validOrder.createdAt,
                                        customerName: validOrder.customerName,
                                        customerEmail: validOrder.customerEmail,
                                        customerPhone: validOrder.customerPhone,
                                        items: validOrder.items.map((item) => ({
                                            name: item.productName,
                                            quantity: item.quantity,
                                            unitPrice: item.unitPrice,
                                            lineTotal: item.lineTotal,
                                        })),
                                        subtotal: validOrder.subtotal,
                                        shippingAmount: validOrder.shippingAmount,
                                        totalAmount: validOrder.totalAmount,
                                        amountDueNow: validOrder.amountDueNow,
                                        cashDueOnDelivery: validOrder.cashDueOnDelivery,
                                        currency: validOrder.currency,
                                        paymentMethod: validOrder.paymentMethod,
                                        paymentStatus: validOrder.paymentStatus,
                                        orderStatus: effectiveOrderStatus,
                                        destinationCity: validOrder.destinationCity,
                                        destinationArea: validOrder.destinationArea,
                                        destinationAddress: validOrder.destinationAddress,
                                        notes: validOrder.notes,
                                    },
                                );

                                if (!opened) {
                                    window.alert(
                                        "Allow pop-ups to print or save the receipt.",
                                    );
                                }
                            }}
                        >
                            <Printer size={16} />
                            {paymentPaid
                                ? "Download paid receipt"
                                : "Download / print receipt"}
                        </button>
                        <button
                            type="button"
                            className="sf-button sf-button--whatsapp"
                            onClick={() => sendOrderToWhatsApp(validOrder)}
                            title={
                                whatsappPhone
                                    ? "Open WhatsApp with the order details ready to send."
                                    : "Add the merchant phone number to the storefront contact settings first."
                            }
                        >
                            <MessageCircle size={17} />
                            Send via WhatsApp
                        </button>
                    </div>
                    {whatsappPhone && (
                        <p className="sf-whatsapp-target">
                            {`WhatsApp recipient: +${whatsappPhone}`}
                        </p>
                    )}
                </div>
            </main>
        );
    }

    return (
        <main className="sf-success-page">
            <div className="sf-success-card">
                <div className="sf-success-icon">
                    <Check size={30} />
                </div>
                <p className="sf-eyebrow">
                    <span />
                    Preview complete
                </p>
                <h1>Checkout preview finished.</h1>
                <p>
                    Preview mode does not create a customer or order in the backend.
                </p>
                <div className="sf-success-reference">
                    <Sparkles size={17} />
                    Preview order #STORE-2048
                </div>
                <button
                    type="button"
                    className="sf-button sf-button--primary"
                    onClick={() => navigateTo("/products")}
                >
                    Continue shopping
                    <ArrowRight size={16} />
                </button>
            </div>
        </main>
    );
}
