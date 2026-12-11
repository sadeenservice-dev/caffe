import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button } from '../../components/Button';
import { Dialog } from '../../components/Dialog';
import { DRINK_ART_KEYS, DrinkArt } from '../../components/DrinkArt';
import { EmptyState } from '../../components/EmptyState';
import { ErrorState } from '../../components/ErrorState';
import { Marker } from '../../components/Marker';
import { Numeral } from '../../components/Numeral';
import { RowMenu, RowMenuItem } from '../../components/RowMenu';
import { Sheet } from '../../components/Sheet';
import { Skeleton } from '../../components/Skeleton';
import { api, selectors, useAlbaState } from '../../data/api';
import {
  Allergen,
  CategoryId,
  DrinkArtKey,
  IngredientId,
  ModifierGroupId,
  ModifierOptionId,
  Product,
  ProductId,
  RecipeLine,
  StationCode,
} from '../../domain/types';
import { formatCents } from '../../logic/pricing';
import {
  clearFormDraft,
  loadFormDraft,
  saveFormDraft,
} from '../../utils/preferences';

const ALL_ALLERGENS: Allergen[] = [
  'Dairy',
  'Nut',
  'Gluten',
  'Eggs',
  'Soy',
  'Sesame',
];

interface ProductDraftPayload {
  editingProductId: ProductId | null;
  name: string;
  slug: string;
  categoryId: CategoryId;
  priceDollars: string;
  station: StationCode;
  prepSeconds: string;
  artKey: DrinkArtKey;
  description: string;
  allergens: Allergen[];
  linkedGroupIds: ModifierGroupId[];
  isActive: boolean;
  recipeLines: RecipeLine[];
}

export interface AdminMenuSectionProps {
  isLoading?: boolean;
}

export const AdminMenuSection: React.FC<AdminMenuSectionProps> = ({
  isLoading = false,
}) => {
  const state = useAlbaState();
  const [searchParams, setSearchParams] = useSearchParams();
  const [subTab, setSubTab] = useState<'PRODUCTS' | 'CATEGORIES' | 'MODIFIERS'>(
    'PRODUCTS'
  );

  // Max 2 inline filters (Search + Availability) + Filters sheet
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [stationFilter, setStationFilter] = useState<'ALL' | StationCode>(
    'ALL'
  );
  const [availabilityFilter, setAvailabilityFilter] = useState<
    'ALL' | 'AVAILABLE' | 'LOW' | 'OUT' | 'PAUSED' | 'ARCHIVED'
  >('ALL');
  const [filtersSheetOpen, setFiltersSheetOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState<ProductId[]>([]);

  // Quick Price Edit Sheet (opened via RowMenu)
  const [quickPriceProduct, setQuickPriceProduct] = useState<Product | null>(
    null
  );
  const [quickPriceDollars, setQuickPriceDollars] = useState('');
  const [quickPriceError, setQuickPriceError] = useState<string | null>(null);

  // Archive confirmation Dialog
  const [archiveConfirmProduct, setArchiveConfirmProduct] =
    useState<Product | null>(null);
  const [showArchiveInEditor, setShowArchiveInEditor] = useState(false);

  // Slide-over product editor sheet (2 tabs: Details | Recipes) + draft persistence
  const [editorOpen, setEditorOpen] = useState(false);
  const [editorTab, setEditorTab] = useState<'DETAILS' | 'RECIPES'>('DETAILS');
  const [restoredDraftNotice, setRestoredDraftNotice] = useState(false);
  const [editingProductId, setEditingProductId] = useState<ProductId | null>(
    null
  );
  const [editName, setEditName] = useState('');
  const [editSlug, setEditSlug] = useState('');
  const [editCategoryId, setEditCategoryId] = useState<CategoryId>(
    state.categories[0]?.id || ('cat-espresso' as CategoryId)
  );
  const [editPriceDollars, setEditPriceDollars] = useState('4.50');
  const [editStation, setEditStation] = useState<StationCode>('BAR');
  const [editPrepSeconds, setEditPrepSeconds] = useState('90');
  const [editArtKey, setEditArtKey] = useState<DrinkArtKey>('latte');
  const [editDescription, setEditDescription] = useState('');
  const [editAllergens, setEditAllergens] = useState<Allergen[]>([]);
  const [editLinkedGroupIds, setEditLinkedGroupIds] = useState<
    ModifierGroupId[]
  >([]);
  const [editIsActive, setEditIsActive] = useState(true);
  const [editRecipeLines, setEditRecipeLines] = useState<RecipeLine[]>([]);
  const [editorError, setEditorError] = useState<string | null>(null);
  const [recipeFeedback, setRecipeFeedback] = useState<string | null>(null);
  const [outageSimIngredientId, setOutageSimIngredientId] =
    useState<IngredientId>('ing-whole-milk' as IngredientId);

  // Category creation / edit state
  const [newCategoryName, setNewCategoryName] = useState('');
  const [editingCategoryId, setEditingCategoryId] = useState<CategoryId | null>(
    null
  );
  const [editingCategoryName, setEditingCategoryName] = useState('');
  const [categoryError, setCategoryError] = useState<string | null>(null);

  // Modifier option edit state
  const [editingOptionId, setEditingOptionId] =
    useState<ModifierOptionId | null>(null);
  const [editOptionGroupId, setEditOptionGroupId] =
    useState<ModifierGroupId | null>(null);
  const [editOptionName, setEditOptionName] = useState('');
  const [editOptionPriceDeltaDollars, setEditOptionPriceDeltaDollars] =
    useState('0.00');
  const [editOptionIngredientId, setEditOptionIngredientId] =
    useState<string>('');
  const [editOptionQuantityDelta, setEditOptionQuantityDelta] = useState('0');

  // New modifier option form per group
  const [addingOptionGroupId, setAddingOptionGroupId] =
    useState<ModifierGroupId | null>(null);
  const [newOptionName, setNewOptionName] = useState('');
  const [newOptionCode, setNewOptionCode] = useState('');
  const [newOptionDeltaDollars, setNewOptionDeltaDollars] = useState('0.50');

  // Action feedback / error banner
  const [bannerMessage, setBannerMessage] = useState<{
    tone: 'ok' | 'warn';
    text: string;
  } | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const activeCategories = useMemo(
    () =>
      [...state.categories]
        .filter((c) => !c.isArchived)
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [state.categories]
  );

  const activeProducts = useMemo(
    () =>
      state.products
        .filter((p) => !p.isArchived)
        .sort((a, b) => a.name.localeCompare(b.name)),
    [state.products]
  );

  const allLedgerRows = useMemo(
    () => selectors.selectAdminProductLedger(state),
    [state]
  );

  const filteredRows = useMemo(
    () =>
      selectors.selectAdminProductLedger(state, {
        categoryId: categoryFilter,
        station: stationFilter,
        statusFilter: availabilityFilter,
        searchQuery,
      }),
    [state, categoryFilter, stationFilter, availabilityFilter, searchQuery]
  );

  const ingredientsList = useMemo(
    () =>
      Object.values(state.ingredients).sort((a, b) =>
        a.name.localeCompare(b.name)
      ),
    [state.ingredients]
  );

  // Calm summary metrics across active menu
  const summaryStats = useMemo(() => {
    const activeRows = allLedgerRows.filter((r) => !r.product.isArchived);
    let availableNow = 0;
    let lowOrPaused = 0;
    let marginSum = 0;

    for (const r of activeRows) {
      const paused = Boolean(
        r.product.pausedUntil && r.product.pausedUntil > state.now
      );
      if (!paused && r.availability.status === 'AVAILABLE') {
        availableNow += 1;
      }
      if (paused || r.availability.status !== 'AVAILABLE') {
        lowOrPaused += 1;
      }
      marginSum += r.mediumMarginPercent;
    }

    return {
      totalActive: activeRows.length,
      availableNow,
      lowOrPaused,
      avgMarginPercent:
        activeRows.length > 0 ? Math.round(marginSum / activeRows.length) : 0,
    };
  }, [allLedgerRows, state.now]);

  const draftKeyFor = (pid: ProductId | null) =>
    pid ? `product_edit_${pid}` : 'product_new';

  const persistProductDraft = (overrides: Partial<ProductDraftPayload>) => {
    const key = draftKeyFor(editingProductId);
    saveFormDraft<ProductDraftPayload>(key, {
      editingProductId,
      name: editName,
      slug: editSlug,
      categoryId: editCategoryId,
      priceDollars: editPriceDollars,
      station: editStation,
      prepSeconds: editPrepSeconds,
      artKey: editArtKey,
      description: editDescription,
      allergens: editAllergens,
      linkedGroupIds: editLinkedGroupIds,
      isActive: editIsActive,
      recipeLines: editRecipeLines,
      ...overrides,
    });
  };

  const applyProductDefaults = (product: Product | null) => {
    if (!product) {
      setEditingProductId(null);
      setEditName('');
      setEditSlug('');
      setEditCategoryId(
        activeCategories[0]?.id || ('cat-espresso' as CategoryId)
      );
      setEditPriceDollars('4.75');
      setEditStation('BAR');
      setEditPrepSeconds('95');
      setEditArtKey('latte');
      setEditDescription('Rich double-shot espresso with textured steamed milk.');
      setEditAllergens(['Dairy']);
      setEditLinkedGroupIds(
        state.modifierGroups
          .filter((g) =>
            ['SIZE', 'MILK', 'SHOTS', 'SUGAR', 'TEMPERATURE'].includes(g.code)
          )
          .map((g) => g.id)
      );
      setEditIsActive(true);
      setEditRecipeLines([
        { ingredientId: 'ing-espresso-beans' as IngredientId, quantity: 18 },
        { ingredientId: 'ing-whole-milk' as IngredientId, quantity: 220 },
        { ingredientId: 'ing-cups-12oz' as IngredientId, quantity: 1 },
      ]);
      return;
    }

    const linkedGroupIds = state.productModifierLinks
      .filter((l) => l.productId === product.id)
      .map((l) => l.groupId);
    const rec =
      state.recipes.find(
        (r) =>
          r.productId === product.id &&
          (r.size === 'Medium' || r.size === 'Standard')
      ) || state.recipes.find((r) => r.productId === product.id);

    setEditingProductId(product.id);
    setEditName(product.name);
    setEditSlug(product.slug);
    setEditCategoryId(product.categoryId);
    setEditPriceDollars((product.basePriceCents / 100).toFixed(2));
    setEditStation(product.station);
    setEditPrepSeconds(String(product.prepSeconds));
    setEditArtKey((product.artKey as DrinkArtKey) || 'latte');
    setEditDescription(product.description || '');
    setEditAllergens([...product.allergens]);
    setEditLinkedGroupIds(linkedGroupIds);
    setEditIsActive(product.isActive);
    setEditRecipeLines(rec ? rec.lines.map((r) => ({ ...r })) : []);
  };

  const openCreateProduct = () => {
    setShowArchiveInEditor(false);
    setEditorError(null);
    setRecipeFeedback(null);
    setEditorTab('DETAILS');
    const saved = loadFormDraft<ProductDraftPayload>(draftKeyFor(null));
    if (saved) {
      setEditingProductId(null);
      setEditName(saved.name);
      setEditSlug(saved.slug);
      setEditCategoryId(saved.categoryId);
      setEditPriceDollars(saved.priceDollars);
      setEditStation(saved.station);
      setEditPrepSeconds(saved.prepSeconds);
      setEditArtKey(saved.artKey);
      setEditDescription(saved.description);
      setEditAllergens(saved.allergens);
      setEditLinkedGroupIds(saved.linkedGroupIds);
      setEditIsActive(saved.isActive);
      setEditRecipeLines(saved.recipeLines);
      setRestoredDraftNotice(true);
    } else {
      applyProductDefaults(null);
      setRestoredDraftNotice(false);
    }
    setEditorOpen(true);
  };

  const openEditProduct = (
    product: Product,
    initialTab: 'DETAILS' | 'RECIPES' = 'DETAILS'
  ) => {
    setShowArchiveInEditor(false);
    setEditorError(null);
    setRecipeFeedback(null);
    setEditorTab(initialTab);
    const saved = loadFormDraft<ProductDraftPayload>(draftKeyFor(product.id));
    if (saved) {
      setEditingProductId(product.id);
      setEditName(saved.name);
      setEditSlug(saved.slug);
      setEditCategoryId(saved.categoryId);
      setEditPriceDollars(saved.priceDollars);
      setEditStation(saved.station);
      setEditPrepSeconds(saved.prepSeconds);
      setEditArtKey(saved.artKey);
      setEditDescription(saved.description);
      setEditAllergens(saved.allergens);
      setEditLinkedGroupIds(saved.linkedGroupIds);
      setEditIsActive(saved.isActive);
      setEditRecipeLines(saved.recipeLines);
      setRestoredDraftNotice(true);
    } else {
      applyProductDefaults(product);
      setRestoredDraftNotice(false);
    }
    const defaultOutageIng =
      (saved?.recipeLines || []).find((l) => l.ingredientId === 'ing-whole-milk')
        ?.ingredientId ||
      (saved?.recipeLines || [])[0]?.ingredientId ||
      ('ing-whole-milk' as IngredientId);
    if (state.ingredients[defaultOutageIng]) {
      setOutageSimIngredientId(defaultOutageIng);
    }
    setEditorOpen(true);
  };

  const closeEditor = () => {
    setEditorOpen(false);
    if (searchParams.has('tab') || searchParams.has('product')) {
      const next = new URLSearchParams(searchParams);
      next.delete('tab');
      next.delete('product');
      setSearchParams(next, { replace: true });
    }
  };

  // Support deep link /admin/menu?tab=recipes(&product=...) and /admin/recipes redirect
  useEffect(() => {
    if (searchParams.get('tab') !== 'recipes') return;
    const requestedProductId = searchParams.get('product');
    const targetProduct =
      (requestedProductId
        ? activeProducts.find((p) => p.id === requestedProductId)
        : undefined) ||
      activeProducts.find(
        (p) => p.slug === 'latte' || p.slug === 'flat-white'
      ) ||
      activeProducts[0];

    if (targetProduct) {
      setSubTab('PRODUCTS');
      openEditProduct(targetProduct, 'RECIPES');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const handleDiscardEditorDraft = () => {
    clearFormDraft(draftKeyFor(editingProductId));
    const prod = editingProductId
      ? state.products.find((p) => p.id === editingProductId) || null
      : null;
    applyProductDefaults(prod);
    setRestoredDraftNotice(false);
    setRecipeFeedback(null);
  };

  // Live preview of cost, margin, milk variants & servings inside the editor sheet
  const activeEditingProduct = editingProductId
    ? state.products.find((p) => p.id === editingProductId) || null
    : null;

  const fullDraftRecipePreview = useMemo(() => {
    if (!activeEditingProduct) return null;
    const simulatedState = {
      ...state,
      recipes: state.recipes.map((r) =>
        r.productId === activeEditingProduct.id
          ? { ...r, lines: editRecipeLines }
          : r
      ),
    };
    return selectors.selectProductRecipeCostTable(
      simulatedState,
      activeEditingProduct.id
    );
  }, [state, activeEditingProduct, editRecipeLines]);

  const unsavedProductCostPreview = useMemo(() => {
    const priceCents = Math.max(
      0,
      Math.round(parseFloat(editPriceDollars || '0') * 100)
    );
    const sizes: Array<{
      size: 'Small' | 'Medium' | 'Large';
      scale: number;
      priceDelta: number;
    }> = [
      { size: 'Small', scale: 0.8, priceDelta: -50 },
      { size: 'Medium', scale: 1.0, priceDelta: 0 },
      { size: 'Large', scale: 1.25, priceDelta: 75 },
    ];

    const sizeBreakdowns = sizes.map((s) => {
      let cost = 0;
      let servings = Infinity;
      for (const line of editRecipeLines) {
        const ing = state.ingredients[line.ingredientId];
        if (!ing) continue;
        const scaledQty =
          ing.unit === 'pcs'
            ? line.quantity
            : Math.round(line.quantity * s.scale);
        cost += scaledQty * ing.costPerUnitCents;
        if (scaledQty > 0) {
          const possible = Math.floor(Math.max(0, ing.onHand) / scaledQty);
          if (possible < servings) servings = possible;
        }
      }
      const sellCents = Math.max(50, priceCents + s.priceDelta);
      const roundedCost = Math.round(cost);
      const marginCents = sellCents - roundedCost;
      const marginPercent =
        sellCents > 0
          ? Math.round((marginCents / sellCents) * 1000) / 10
          : 0;
      return {
        size: s.size,
        sellPriceCents: sellCents,
        costCents: roundedCost,
        marginCents,
        marginPercent,
        servingsPossible: servings === Infinity ? 999 : servings,
      };
    });

    return {
      sizeBreakdowns,
      milkVariations: [] as NonNullable<
        typeof fullDraftRecipePreview
      >['milkVariations'],
    };
  }, [editPriceDollars, editRecipeLines, state.ingredients]);

  const recipeMatrix = fullDraftRecipePreview || unsavedProductCostPreview;
  const mediumRow =
    recipeMatrix.sizeBreakdowns.find((s) => s.size === 'Medium') ||
    recipeMatrix.sizeBreakdowns[0];

  const outageSimulation = useMemo(
    () =>
      selectors.selectWhatBreaksIfIngredientOut(state, outageSimIngredientId),
    [state, outageSimIngredientId]
  );

  const handleSaveProduct = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setEditorError(null);
    const basePriceCents = Math.round(
      parseFloat(editPriceDollars || '0') * 100
    );
    const prepSeconds = parseInt(editPrepSeconds || '60', 10);

    const res = await api.upsertProduct({
      id: editingProductId || undefined,
      name: editName,
      slug: editSlug,
      categoryId: editCategoryId,
      basePriceCents,
      station: editStation,
      prepSeconds,
      artKey: editArtKey,
      description: editDescription,
      allergens: editAllergens,
      modifierLinks: editLinkedGroupIds.map((gid) => ({ groupId: gid })),
      isActive: editIsActive,
      recipeLines: editRecipeLines,
    });

    if (!res.ok) {
      setEditorError(res.error || 'Could not save product.');
      return;
    }

    clearFormDraft(draftKeyFor(editingProductId));
    setRestoredDraftNotice(false);
    closeEditor();
    setBannerMessage({
      tone: 'ok',
      text: editingProductId
        ? `Updated "${res.data?.name}" (${formatCents(
            res.data?.basePriceCents || basePriceCents
          )}). Existing open orders keep their original price.`
        : `Added "${res.data?.name}" to menu.`,
    });
  };

  const handleSaveRecipeOnly = async () => {
    if (!editingProductId) {
      await handleSaveProduct();
      return;
    }
    setEditorError(null);
    setRecipeFeedback(null);
    const res = await api.upsertRecipe({
      productId: editingProductId,
      lines: editRecipeLines,
    });
    if (!res.ok) {
      setEditorError(res.error || 'Could not update recipe.');
      return;
    }
    clearFormDraft(draftKeyFor(editingProductId));
    setRestoredDraftNotice(false);
    setRecipeFeedback(
      `Saved recipe for ${
        activeEditingProduct?.name || editName
      }. Cost, margin, and servings left updated across the café.`
    );
  };

  const handleSaveQuickPrice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickPriceProduct) return;
    setQuickPriceError(null);
    const cents = Math.round(parseFloat(quickPriceDollars || '0') * 100);
    if (Number.isNaN(cents) || cents < 10) {
      setQuickPriceError('Enter a valid price of at least $0.10.');
      return;
    }

    const res = await api.upsertProduct({
      id: quickPriceProduct.id,
      name: quickPriceProduct.name,
      slug: quickPriceProduct.slug,
      categoryId: quickPriceProduct.categoryId,
      basePriceCents: cents,
      station: quickPriceProduct.station,
      prepSeconds: quickPriceProduct.prepSeconds,
      allergens: quickPriceProduct.allergens,
      artKey: quickPriceProduct.artKey,
      isActive: quickPriceProduct.isActive,
      description: quickPriceProduct.description,
    });
    if (!res.ok) {
      setQuickPriceError(res.error || 'Could not update price.');
      return;
    }

    const name = quickPriceProduct.name;
    setQuickPriceProduct(null);
    setBannerMessage({
      tone: 'ok',
      text: `Updated "${name}" price to ${formatCents(
        cents
      )}. Open orders keep their original price.`,
    });
  };

  const handleToggleSelectAll = () => {
    if (selectedIds.length === filteredRows.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filteredRows.map((r) => r.product.id));
    }
  };

  const handleBulkAction = async (
    action: 'ACTIVATE' | 'DEACTIVATE' | 'PAUSE_15M' | 'RESUME'
  ) => {
    if (selectedIds.length === 0) return;
    setErrorMessage(null);

    if (action === 'ACTIVATE' || action === 'DEACTIVATE') {
      const res = await api.bulkUpdateProducts({
        productIds: selectedIds,
        action: { type: 'SET_ACTIVE', isActive: action === 'ACTIVATE' },
      });
      if (!res.ok) {
        setErrorMessage(res.error || 'Bulk menu update failed.');
        return;
      }
      setBannerMessage({
        tone: 'ok',
        text: `Updated ${res.data?.updatedCount || selectedIds.length} item(s).`,
      });
      setSelectedIds([]);
      return;
    }

    if (action === 'PAUSE_15M') {
      for (const pid of selectedIds) {
        await api.pauseProduct(pid, 'Busy', 15);
      }
    } else if (action === 'RESUME') {
      for (const pid of selectedIds) {
        await api.resumeProduct(pid);
      }
    }

    setBannerMessage({
      tone: 'ok',
      text: `Updated ${selectedIds.length} item(s).`,
    });
    setSelectedIds([]);
  };

  const handleMoveCategory = async (index: number, delta: -1 | 1) => {
    const ids = activeCategories.map((c) => c.id);
    const target = index + delta;
    if (target < 0 || target >= ids.length) return;
    const copy = [...ids];
    const [moved] = copy.splice(index, 1);
    copy.splice(target, 0, moved);
    await api.reorderCategories(copy);
  };

  const extraFilterCount =
    (categoryFilter !== 'ALL' ? 1 : 0) + (stationFilter !== 'ALL' ? 1 : 0);

  if (isLoading) {
    return (
      <div className="space-y-6" aria-busy="true" aria-label="Loading menu">
        <div className="rounded-[28px] bg-[var(--raised)] p-6 alba-e1">
          <Skeleton rows={2} heightClass="h-12" />
        </div>
        <div className="rounded-[28px] bg-[var(--raised)] p-6 alba-e1">
          <Skeleton rows={5} heightClass="h-14" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6" data-explain="admin-menu-section">
      {errorMessage && (
        <ErrorState
          title="Menu update error"
          message={errorMessage}
          retryLabel="Dismiss"
          onRetry={() => setErrorMessage(null)}
        />
      )}

      {bannerMessage && (
        <div
          role="status"
          className={`flex items-center justify-between rounded-[18px] px-4 py-3 text-[14px] font-medium ${
            bannerMessage.tone === 'warn'
              ? 'bg-[var(--warn-soft)] text-[var(--ink)]'
              : 'bg-[var(--brand-soft)] text-[var(--brand)]'
          }`}
        >
          <span>{bannerMessage.text}</span>
          <button
            type="button"
            onClick={() => setBannerMessage(null)}
            className="ml-4 text-[13px] font-medium hover:underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Calm Top Summary Panel + Single Primary Action */}
      <section
        aria-label="Menu summary"
        className="rounded-[28px] bg-[var(--raised)] p-5 sm:p-6 alba-e1 flex flex-wrap items-end justify-between gap-5"
      >
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-6 flex-1 min-w-[220px]">
          <div>
            <span className="text-[13px] text-[var(--muted)] block">
              Active items
            </span>
            <Numeral
              value={summaryStats.totalActive}
              className="font-display font-semibold text-3xl text-[var(--ink)] mt-1 block"
            />
          </div>
          <div>
            <span className="text-[13px] text-[var(--muted)] block">
              Available now
            </span>
            <Numeral
              value={summaryStats.availableNow}
              className="font-display font-semibold text-3xl text-[var(--brand)] mt-1 block"
            />
          </div>
          <div>
            <span className="text-[13px] text-[var(--muted)] block">
              Low or paused
            </span>
            <Numeral
              value={summaryStats.lowOrPaused}
              className={`font-display font-semibold text-3xl mt-1 block ${
                summaryStats.lowOrPaused > 0
                  ? 'text-[var(--warn)]'
                  : 'text-[var(--ink)]'
              }`}
            />
          </div>
          <div>
            <span className="text-[13px] text-[var(--muted)] block">
              Avg gross margin
            </span>
            <span className="font-display font-semibold text-3xl text-[var(--ink)] mt-1 block tabular-nums">
              {summaryStats.avgMarginPercent}%
            </span>
          </div>
        </div>

        <Button variant="primary" size="md" onClick={openCreateProduct}>
          + Add product
        </Button>
      </section>

      {/* Sub-navigation bar */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--line)] pb-4">
        <button
          type="button"
          onClick={() => setSubTab('PRODUCTS')}
          className={`min-h-[40px] px-4 py-2 rounded-full text-[14px] font-medium transition-colors cursor-pointer ${
            subTab === 'PRODUCTS'
              ? 'bg-[var(--brand)] text-[var(--brand-ink)] alba-e1'
              : 'bg-[var(--surface-2)] text-[var(--ink-2)] hover:text-[var(--ink)]'
          }`}
        >
          Products ({summaryStats.totalActive})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('CATEGORIES')}
          className={`min-h-[40px] px-4 py-2 rounded-full text-[14px] font-medium transition-colors cursor-pointer ${
            subTab === 'CATEGORIES'
              ? 'bg-[var(--brand)] text-[var(--brand-ink)] alba-e1'
              : 'bg-[var(--surface-2)] text-[var(--ink-2)] hover:text-[var(--ink)]'
          }`}
        >
          Categories ({activeCategories.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('MODIFIERS')}
          className={`min-h-[40px] px-4 py-2 rounded-full text-[14px] font-medium transition-colors cursor-pointer ${
            subTab === 'MODIFIERS'
              ? 'bg-[var(--brand)] text-[var(--brand-ink)] alba-e1'
              : 'bg-[var(--surface-2)] text-[var(--ink-2)] hover:text-[var(--ink)]'
          }`}
        >
          Options ({state.modifierGroups.length})
        </button>
      </div>

      {/* SUB-TAB 1: PRODUCTS TABLE */}
      {subTab === 'PRODUCTS' && (
        <div className="space-y-4">
          {/* Max 2 inline controls (Search + Availability) + Filters sheet */}
          <div className="flex flex-wrap items-center gap-3">
            <div className="w-full sm:flex-1 sm:min-w-[200px]">
              <label htmlFor="menu-search" className="sr-only">
                Search menu
              </label>
              <input
                id="menu-search"
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search products or categories..."
                className="w-full min-h-[44px] px-4 py-2 rounded-[14px] bg-[var(--raised)] border border-[var(--line)] text-[14px] text-[var(--ink)] focus:outline-none focus:ring-2 focus:ring-[var(--brand)]"
              />
            </div>

            <select
              aria-label="Availability filter"
              value={availabilityFilter}
              onChange={(e) =>
                setAvailabilityFilter(
                  e.target.value as typeof availabilityFilter
                )
              }
              className="min-h-[44px] px-3.5 py-2 rounded-[14px] bg-[var(--raised)] border border-[var(--line)] text-[14px] text-[var(--ink)]"
            >
              <option value="ALL">All active items</option>
              <option value="AVAILABLE">Available</option>
              <option value="LOW">Low stock</option>
              <option value="OUT">Unavailable</option>
              <option value="PAUSED">Paused (15m)</option>
              <option value="ARCHIVED">Archived</option>
            </select>

            <Button
              variant="secondary"
              size="sm"
              onClick={() => setFiltersSheetOpen(true)}
            >
              Filters{extraFilterCount > 0 ? ` (${extraFilterCount})` : ''}
            </Button>
          </div>

          {/* Bulk action bar when rows are selected */}
          {selectedIds.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[20px] bg-[var(--brand-soft)] px-4 py-3 text-[14px]">
              <span className="font-medium text-[var(--ink)]">
                {selectedIds.length} item(s) selected
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => handleBulkAction('ACTIVATE')}
                >
                  Enable
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => handleBulkAction('DEACTIVATE')}
                >
                  Disable
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => handleBulkAction('PAUSE_15M')}
                >
                  Pause 15 min
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => handleBulkAction('RESUME')}
                >
                  Resume
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setSelectedIds([])}
                >
                  Clear
                </Button>
              </div>
            </div>
          )}

          {/* Products Table or Empty State */}
          {filteredRows.length === 0 ? (
            <EmptyState
              title="No matching menu items"
              description="Clear your search or filters to view your active drinks and pastries."
              actionLabel="Reset filters"
              onAction={() => {
                setSearchQuery('');
                setAvailabilityFilter('ALL');
                setCategoryFilter('ALL');
                setStationFilter('ALL');
              }}
            />
          ) : (
            <div className="rounded-[28px] bg-[var(--raised)] alba-e1 overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-[14px]">
                  <thead>
                    <tr className="border-b border-[var(--line)] bg-[var(--surface)]/60 text-[13px] font-medium text-[var(--muted)] sticky top-0">
                      <th className="w-10 px-4 py-3.5">
                        <input
                          type="checkbox"
                          aria-label="Select all visible products"
                          checked={
                            filteredRows.length > 0 &&
                            selectedIds.length === filteredRows.length
                          }
                          onChange={handleToggleSelectAll}
                          className="h-4 w-4 accent-[var(--brand)] rounded"
                        />
                      </th>
                      <th className="px-4 py-3.5 font-medium">Product</th>
                      <th className="px-3 py-3.5 font-medium">Category</th>
                      <th className="px-3 py-3.5 font-medium">Station</th>
                      <th className="px-3 py-3.5 text-right font-medium">
                        Price (M)
                      </th>
                      <th className="px-3 py-3.5 text-right font-medium">
                        Margin
                      </th>
                      <th className="px-3 py-3.5 text-right font-medium">
                        Servings
                      </th>
                      <th className="px-3 py-3.5 font-medium">Availability</th>
                      <th className="px-4 py-3.5 text-right font-medium">
                        <span className="sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--line)]">
                    {filteredRows.map((row) => {
                      const {
                        product,
                        categoryName,
                        availability,
                        mediumCostCents,
                        mediumMarginPercent,
                        mediumServingsPossible,
                      } = row;
                      const isPaused = Boolean(
                        product.pausedUntil && product.pausedUntil > state.now
                      );
                      const isArchived = Boolean(product.isArchived);
                      const isSelected = selectedIds.includes(product.id);

                      const rowMenuItems: RowMenuItem[] = [
                        {
                          label: 'Edit details',
                          onSelect: () => openEditProduct(product, 'DETAILS'),
                        },
                        {
                          label: 'Edit recipe & margins',
                          onSelect: () => openEditProduct(product, 'RECIPES'),
                        },
                        {
                          label: 'Quick edit price',
                          onSelect: () => {
                            setQuickPriceProduct(product);
                            setQuickPriceDollars(
                              (product.basePriceCents / 100).toFixed(2)
                            );
                            setQuickPriceError(null);
                          },
                        },
                        ...(!isArchived
                          ? [
                              isPaused
                                ? {
                                    label: 'Resume ordering',
                                    onSelect: () =>
                                      api.resumeProduct(product.id),
                                  }
                                : {
                                    label: 'Pause 15 min',
                                    onSelect: () =>
                                      api.pauseProduct(product.id, 'Busy', 15),
                                  },
                              {
                                label: product.isActive
                                  ? 'Disable on menu'
                                  : 'Enable on menu',
                                onSelect: () =>
                                  api.toggleProductActive(
                                    product.id,
                                    !product.isActive
                                  ),
                              },
                            ]
                          : []),
                        isArchived
                          ? {
                              label: 'Restore from archive',
                              onSelect: () => api.unarchiveProduct(product.id),
                            }
                          : {
                              label: 'Archive product',
                              tone: 'danger',
                              onSelect: () => setArchiveConfirmProduct(product),
                            },
                      ];

                      return (
                        <tr
                          key={product.id}
                          className={`hover:bg-[var(--surface)]/65 transition-colors ${
                            isArchived || !product.isActive ? 'opacity-65' : ''
                          }`}
                        >
                          <td className="px-4 py-2">
                            <input
                              type="checkbox"
                              aria-label={`Select ${product.name}`}
                              checked={isSelected}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setSelectedIds((prev) => [
                                    ...prev,
                                    product.id,
                                  ]);
                                } else {
                                  setSelectedIds((prev) =>
                                    prev.filter((id) => id !== product.id)
                                  );
                                }
                              }}
                              className="h-4 w-4 accent-[var(--brand)] rounded"
                            />
                          </td>

                          <td className="px-4 py-2">
                            <div className="min-h-[44px] flex flex-col justify-center">
                              <button
                                type="button"
                                onClick={() =>
                                  openEditProduct(product, 'DETAILS')
                                }
                                className="text-left group cursor-pointer"
                              >
                                <div className="font-display font-semibold text-[15px] text-[var(--ink)] group-hover:text-[var(--brand)]">
                                  {product.name}
                                </div>
                                <div className="text-[13px] text-[var(--muted)]">
                                  {product.prepSeconds}s prep
                                  {product.allergens.length > 0 &&
                                    ` · ${product.allergens.join(', ')}`}
                                </div>
                              </button>
                            </div>
                          </td>

                          <td className="px-3 py-2 text-[var(--ink-2)] whitespace-nowrap">
                            {categoryName}
                          </td>

                          <td className="px-3 py-2 whitespace-nowrap">
                            <span className="inline-block rounded-full bg-[var(--surface-2)] px-2.5 py-0.5 text-[13px] font-medium text-[var(--ink-2)]">
                              {product.station === 'BAR' ? 'Bar' : 'Kitchen'}
                            </span>
                          </td>

                          <td className="px-3 py-2 text-right font-display font-semibold text-[15px] text-[var(--ink)] tabular-nums whitespace-nowrap">
                            {formatCents(product.basePriceCents)}
                          </td>

                          <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                            <span className="text-[13px] text-[var(--muted)]">
                              {formatCents(mediumCostCents)}
                            </span>{' '}
                            <span
                              className={`font-display font-semibold text-[14px] ${
                                mediumMarginPercent >= 65
                                  ? 'text-[var(--brand)]'
                                  : mediumMarginPercent >= 50
                                  ? 'text-[var(--ink)]'
                                  : 'text-[var(--warn)]'
                              }`}
                            >
                              ({mediumMarginPercent}%)
                            </span>
                          </td>

                          <td className="px-3 py-2 text-right font-semibold tabular-nums whitespace-nowrap">
                            {mediumServingsPossible}
                          </td>

                          <td className="px-3 py-2 whitespace-nowrap">
                            {isArchived ? (
                              <Marker kind="neutral" label="Archived" />
                            ) : isPaused ? (
                              <Marker kind="paused" label="Paused (15m)" />
                            ) : availability.status === 'AVAILABLE' ? (
                              <Marker kind="available" label="Available" />
                            ) : availability.status === 'LOW' ? (
                              <div>
                                <Marker kind="low" label="Low stock" />
                                <div className="text-[12px] text-[var(--muted)] mt-0.5">
                                  {availability.reason ||
                                    `${availability.servingsRemaining} left`}
                                </div>
                              </div>
                            ) : (
                              <div>
                                <Marker
                                  kind="unavailable"
                                  label="Unavailable"
                                />
                                <div className="text-[12px] text-[var(--muted)] mt-0.5">
                                  {availability.reason || 'Unavailable'}
                                </div>
                              </div>
                            )}
                          </td>

                          <td className="px-4 py-2 text-right">
                            <RowMenu
                              label={`Actions for ${product.name}`}
                              items={rowMenuItems}
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* SUB-TAB 2: CATEGORIES LEDGER */}
      {subTab === 'CATEGORIES' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-end gap-3 rounded-[24px] bg-[var(--raised)] p-5 alba-e1">
            <div className="flex-1 min-w-[220px]">
              <label
                htmlFor="new-category-name"
                className="block text-[13px] font-medium text-[var(--ink-2)] mb-1"
              >
                New category name
              </label>
              <input
                id="new-category-name"
                type="text"
                value={newCategoryName}
                onChange={(e) => setNewCategoryName(e.target.value)}
                placeholder="e.g. Seasonal Specials"
                className="w-full min-h-[44px] px-3.5 py-2 rounded-[14px] bg-[var(--surface)] border border-[var(--line)] text-[14px] text-[var(--ink)] focus:outline-none focus:ring-2 focus:ring-[var(--brand)]"
              />
            </div>
            <Button
              variant="secondary"
              size="md"
              onClick={async () => {
                setCategoryError(null);
                const res = await api.upsertCategory({ name: newCategoryName });
                if (!res.ok) {
                  setCategoryError(res.error || 'Could not create category');
                  return;
                }
                setNewCategoryName('');
                setBannerMessage({
                  tone: 'ok',
                  text: `Added category "${res.data?.name}".`,
                });
              }}
            >
              Add category
            </Button>
          </div>

          {categoryError && (
            <ErrorState
              title="Category update error"
              message={categoryError}
              retryLabel="Dismiss"
              onRetry={() => setCategoryError(null)}
            />
          )}

          {activeCategories.length === 0 ? (
            <EmptyState
              title="No active categories"
              description="Add a menu category above to organize drinks and pastries."
            />
          ) : (
            <div className="rounded-[28px] bg-[var(--raised)] alba-e1 overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-[14px]">
                  <thead>
                    <tr className="border-b border-[var(--line)] bg-[var(--surface)]/60 text-[13px] font-medium text-[var(--muted)]">
                      <th className="px-5 sm:px-6 py-3.5 font-medium">Order</th>
                      <th className="px-4 py-3.5 font-medium">
                        Category name
                      </th>
                      <th className="px-4 py-3.5 font-medium">Active items</th>
                      <th className="px-5 sm:px-6 py-3.5 text-right font-medium">
                        <span className="sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--line)]">
                    {activeCategories.map((cat, idx) => {
                      const count = state.products.filter(
                        (p) => p.categoryId === cat.id && !p.isArchived
                      ).length;
                      const isEditing = editingCategoryId === cat.id;

                      return (
                        <tr
                          key={cat.id}
                          className="hover:bg-[var(--surface)]/65 transition-colors"
                        >
                          <td className="px-5 sm:px-6 py-2">
                            <div className="min-h-[44px] inline-flex items-center gap-1.5">
                              <span className="w-6 text-[var(--muted)] tabular-nums">
                                {idx + 1}
                              </span>
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => handleMoveCategory(idx, -1)}
                                className="min-h-[36px] min-w-[36px] rounded-[10px] bg-[var(--surface-2)] px-2.5 py-1.5 text-[13px] disabled:opacity-30 cursor-pointer"
                                aria-label={`Move ${cat.name} up`}
                              >
                                ↑
                              </button>
                              <button
                                type="button"
                                disabled={idx === activeCategories.length - 1}
                                onClick={() => handleMoveCategory(idx, 1)}
                                className="min-h-[36px] min-w-[36px] rounded-[10px] bg-[var(--surface-2)] px-2.5 py-1.5 text-[13px] disabled:opacity-30 cursor-pointer"
                                aria-label={`Move ${cat.name} down`}
                              >
                                ↓
                              </button>
                            </div>
                          </td>

                          <td className="px-4 py-2 font-display font-semibold text-[15px] text-[var(--ink)]">
                            {isEditing ? (
                              <div className="inline-flex flex-wrap items-center gap-2">
                                <input
                                  type="text"
                                  aria-label={`Rename ${cat.name}`}
                                  value={editingCategoryName}
                                  onChange={(e) =>
                                    setEditingCategoryName(e.target.value)
                                  }
                                  className="min-h-[38px] rounded-[10px] border border-[var(--brand)] bg-[var(--surface)] px-3 py-1 text-[14px]"
                                />
                                <Button
                                  variant="primary"
                                  size="sm"
                                  onClick={async () => {
                                    const res = await api.upsertCategory({
                                      id: cat.id,
                                      name: editingCategoryName,
                                    });
                                    if (res.ok) setEditingCategoryId(null);
                                  }}
                                >
                                  Save
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => setEditingCategoryId(null)}
                                >
                                  Cancel
                                </Button>
                              </div>
                            ) : (
                              cat.name
                            )}
                          </td>

                          <td className="px-4 py-2 text-[var(--ink-2)]">
                            {count} item(s)
                          </td>

                          <td className="px-5 sm:px-6 py-2 text-right">
                            <RowMenu
                              label={`Actions for ${cat.name}`}
                              items={[
                                {
                                  label: 'Rename category',
                                  onSelect: () => {
                                    setEditingCategoryId(cat.id);
                                    setEditingCategoryName(cat.name);
                                  },
                                },
                                {
                                  label: 'Archive category',
                                  tone: 'danger',
                                  onSelect: async () => {
                                    setCategoryError(null);
                                    const res = await api.archiveCategory(
                                      cat.id
                                    );
                                    if (!res.ok) {
                                      setCategoryError(
                                        res.error || 'Cannot archive category'
                                      );
                                    }
                                  },
                                },
                              ]}
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* SUB-TAB 3: MODIFIER GROUPS & OPTIONS */}
      {subTab === 'MODIFIERS' && (
        <div className="space-y-5">
          {state.modifierGroups.map((group) => {
            const groupOptions = state.modifierOptions.filter(
              (o) => o.groupId === group.id
            );
            const linkedProductsCount = state.productModifierLinks.filter(
              (l) => l.groupId === group.id
            ).length;

            return (
              <div
                key={group.id}
                className="rounded-[28px] bg-[var(--raised)] p-5 sm:p-6 alba-e1 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] pb-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <h2 className="font-display text-lg font-semibold text-[var(--ink)]">
                        {group.name}
                      </h2>
                      <span className="text-[13px] text-[var(--muted)]">
                        {group.maxChoices === 1
                          ? 'Single choice'
                          : 'Multi choice'}{' '}
                        · {group.required ? 'Required' : 'Optional'} ·{' '}
                        {linkedProductsCount} items
                      </span>
                    </div>
                  </div>

                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setAddingOptionGroupId(
                        addingOptionGroupId === group.id ? null : group.id
                      );
                      setNewOptionName('');
                      setNewOptionCode('');
                      setNewOptionDeltaDollars('0.50');
                    }}
                  >
                    + Add option
                  </Button>
                </div>

                {addingOptionGroupId === group.id && (
                  <div className="flex flex-wrap items-end gap-3 rounded-[20px] bg-[var(--surface)] p-4">
                    <div>
                      <label
                        htmlFor={`new-opt-name-${group.id}`}
                        className="block text-[13px] font-medium text-[var(--ink-2)] mb-1"
                      >
                        Option name
                      </label>
                      <input
                        id={`new-opt-name-${group.id}`}
                        type="text"
                        value={newOptionName}
                        onChange={(e) => setNewOptionName(e.target.value)}
                        placeholder="e.g. Coconut milk"
                        className="min-h-[40px] rounded-[12px] bg-[var(--raised)] border border-[var(--line)] px-3 py-1.5 text-[14px]"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor={`new-opt-code-${group.id}`}
                        className="block text-[13px] font-medium text-[var(--ink-2)] mb-1"
                      >
                        Short label
                      </label>
                      <input
                        id={`new-opt-code-${group.id}`}
                        type="text"
                        value={newOptionCode}
                        onChange={(e) => setNewOptionCode(e.target.value)}
                        placeholder="Coco"
                        className="w-24 min-h-[40px] rounded-[12px] bg-[var(--raised)] border border-[var(--line)] px-3 py-1.5 text-[14px]"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor={`new-opt-delta-${group.id}`}
                        className="block text-[13px] font-medium text-[var(--ink-2)] mb-1"
                      >
                        Extra price ($)
                      </label>
                      <input
                        id={`new-opt-delta-${group.id}`}
                        type="number"
                        step="0.05"
                        value={newOptionDeltaDollars}
                        onChange={(e) =>
                          setNewOptionDeltaDollars(e.target.value)
                        }
                        className="w-28 min-h-[40px] rounded-[12px] bg-[var(--raised)] border border-[var(--line)] px-3 py-1.5 text-[14px]"
                      />
                    </div>
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={async () => {
                        const deltaCents = Math.round(
                          parseFloat(newOptionDeltaDollars || '0') * 100
                        );
                        const res = await api.upsertModifierOption({
                          groupId: group.id,
                          groupCode: group.code,
                          name: newOptionName,
                          shortLabel: newOptionCode || newOptionName,
                          priceDeltaCents: deltaCents,
                          prepSecondsDelta: 0,
                        });
                        if (res.ok) {
                          setAddingOptionGroupId(null);
                        }
                      }}
                    >
                      Save option
                    </Button>
                  </div>
                )}

                <div className="divide-y divide-[var(--line)]">
                  {groupOptions.map((opt) => {
                    const isEditingOpt = editingOptionId === opt.id;
                    const linkedIngId = opt.recipeDelta?.ingredientId;
                    const linkedIng = linkedIngId
                      ? state.ingredients[linkedIngId]
                      : undefined;
                    const ingOut = Boolean(linkedIng && linkedIng.onHand <= 0);

                    return (
                      <div
                        key={opt.id}
                        className="min-h-[56px] flex flex-wrap items-center justify-between gap-3 py-3 text-[14px]"
                      >
                        <div className="flex flex-wrap items-center gap-2.5">
                          <span className="font-display font-semibold text-[var(--ink)]">
                            {opt.name}
                          </span>
                          <span className="text-[13px] text-[var(--muted)]">
                            ({opt.shortLabel})
                          </span>
                          {linkedIng && (
                            <span className="text-[13px] text-[var(--muted)]">
                              · Uses {linkedIng.name}
                            </span>
                          )}
                          {ingOut && (
                            <span className="text-[13px] font-medium text-[var(--danger)]">
                              Out of stock ({linkedIng?.name})
                            </span>
                          )}
                        </div>

                        {isEditingOpt ? (
                          <div className="flex flex-wrap items-center gap-2">
                            <input
                              type="text"
                              aria-label={`Option name for ${opt.name}`}
                              value={editOptionName}
                              onChange={(e) =>
                                setEditOptionName(e.target.value)
                              }
                              className="w-36 min-h-[38px] rounded-[10px] border border-[var(--brand)] bg-[var(--surface)] px-2.5 py-1 text-[13px]"
                            />
                            <input
                              type="number"
                              step="0.05"
                              aria-label={`Price difference in dollars for ${opt.name}`}
                              value={editOptionPriceDeltaDollars}
                              onChange={(e) =>
                                setEditOptionPriceDeltaDollars(e.target.value)
                              }
                              className="w-24 min-h-[38px] rounded-[10px] border border-[var(--brand)] bg-[var(--surface)] px-2.5 py-1 text-right text-[13px]"
                            />
                            <select
                              aria-label={`Linked ingredient for ${opt.name}`}
                              value={editOptionIngredientId}
                              onChange={(e) =>
                                setEditOptionIngredientId(e.target.value)
                              }
                              className="min-h-[38px] rounded-[10px] border border-[var(--line)] bg-[var(--surface)] px-2.5 py-1 text-[13px]"
                            >
                              <option value="">No ingredient link</option>
                              {Object.values(state.ingredients).map((ing) => (
                                <option key={ing.id} value={ing.id}>
                                  {ing.name} ({ing.unit})
                                </option>
                              ))}
                            </select>
                            {editOptionIngredientId && (
                              <input
                                type="number"
                                aria-label={`Ingredient quantity delta for ${opt.name}`}
                                value={editOptionQuantityDelta}
                                onChange={(e) =>
                                  setEditOptionQuantityDelta(e.target.value)
                                }
                                className="w-20 min-h-[38px] rounded-[10px] border border-[var(--brand)] bg-[var(--surface)] px-2 py-1 text-right text-[13px]"
                              />
                            )}
                            <Button
                              variant="primary"
                              size="sm"
                              onClick={async () => {
                                if (!editOptionGroupId) return;
                                const deltaCents = Math.round(
                                  parseFloat(
                                    editOptionPriceDeltaDollars || '0'
                                  ) * 100
                                );
                                const qty = parseFloat(
                                  editOptionQuantityDelta || '0'
                                );
                                await api.upsertModifierOption({
                                  id: opt.id,
                                  groupId: editOptionGroupId,
                                  groupCode: group.code,
                                  name: editOptionName,
                                  shortLabel: opt.shortLabel,
                                  priceDeltaCents: deltaCents,
                                  prepSecondsDelta: opt.prepSecondsDelta,
                                  recipeDelta:
                                    editOptionIngredientId && qty > 0
                                      ? {
                                          ingredientId:
                                            editOptionIngredientId as IngredientId,
                                          quantityDelta: qty,
                                          replacesBaseMilk:
                                            opt.recipeDelta?.replacesBaseMilk,
                                          scaleWithSize:
                                            opt.recipeDelta?.scaleWithSize,
                                        }
                                      : undefined,
                                });
                                setEditingOptionId(null);
                              }}
                            >
                              Save
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => setEditingOptionId(null)}
                            >
                              Cancel
                            </Button>
                          </div>
                        ) : (
                          <div className="flex items-center gap-3">
                            <span className="font-display font-semibold text-[var(--ink)] tabular-nums">
                              {opt.priceDeltaCents === 0
                                ? 'Included'
                                : opt.priceDeltaCents > 0
                                ? `+${formatCents(opt.priceDeltaCents)}`
                                : formatCents(opt.priceDeltaCents)}
                            </span>
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => {
                                setEditingOptionId(opt.id);
                                setEditOptionGroupId(group.id);
                                setEditOptionName(opt.name);
                                setEditOptionPriceDeltaDollars(
                                  (opt.priceDeltaCents / 100).toFixed(2)
                                );
                                setEditOptionIngredientId(
                                  opt.recipeDelta?.ingredientId || ''
                                );
                                setEditOptionQuantityDelta(
                                  String(opt.recipeDelta?.quantityDelta || 0)
                                );
                              }}
                            >
                              Edit
                            </Button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* MENU FILTERS SHEET */}
      <Sheet
        open={filtersSheetOpen}
        onClose={() => setFiltersSheetOpen(false)}
        title="Filter menu items"
        subtitle="Narrow down the product list by category or station."
        width="md"
        footer={
          <div className="flex items-center justify-between w-full">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setCategoryFilter('ALL');
                setStationFilter('ALL');
              }}
            >
              Reset filters
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => setFiltersSheetOpen(false)}
            >
              Apply
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <label className="block space-y-1.5">
            <span className="text-[13px] font-medium text-[var(--ink-2)]">
              Category
            </span>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="w-full min-h-[44px] px-3.5 py-2 rounded-[14px] bg-[var(--surface)] border border-[var(--line)] text-[14px] text-[var(--ink)]"
            >
              <option value="ALL">All categories</option>
              {activeCategories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1.5">
            <span className="text-[13px] font-medium text-[var(--ink-2)]">
              Preparation station
            </span>
            <select
              value={stationFilter}
              onChange={(e) =>
                setStationFilter(e.target.value as 'ALL' | StationCode)
              }
              className="w-full min-h-[44px] px-3.5 py-2 rounded-[14px] bg-[var(--surface)] border border-[var(--line)] text-[14px] text-[var(--ink)]"
            >
              <option value="ALL">All stations (Bar + Kitchen)</option>
              <option value="BAR">Bar station</option>
              <option value="KITCHEN">Kitchen station</option>
            </select>
          </label>
        </div>
      </Sheet>

      {/* QUICK PRICE EDIT SHEET */}
      <Sheet
        open={Boolean(quickPriceProduct)}
        onClose={() => setQuickPriceProduct(null)}
        title={
          quickPriceProduct
            ? `Price · ${quickPriceProduct.name}`
            : 'Quick edit price'
        }
        subtitle="Update base Medium price. Open checks keep their original price."
        width="sm"
        footer={
          <div className="flex items-center justify-end gap-2.5 w-full">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setQuickPriceProduct(null)}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              type="submit"
              form="quick-price-form"
            >
              Save price
            </Button>
          </div>
        }
      >
        {quickPriceProduct && (
          <form
            id="quick-price-form"
            onSubmit={handleSaveQuickPrice}
            className="space-y-4"
          >
            {quickPriceError && (
              <div className="rounded-[14px] bg-[var(--danger)]/15 px-3.5 py-2.5 text-[13px] font-medium text-[var(--danger)]">
                {quickPriceError}
              </div>
            )}
            <label
              htmlFor="quick-price-input"
              className="block space-y-1.5 text-[13px] font-medium text-[var(--ink-2)]"
            >
              <span>Base price (Medium, $)</span>
              <input
                id="quick-price-input"
                type="number"
                step="0.05"
                min="0.10"
                required
                value={quickPriceDollars}
                onChange={(e) => setQuickPriceDollars(e.target.value)}
                className="w-full min-h-[44px] rounded-[14px] bg-[var(--surface)] border border-[var(--line)] px-3.5 py-2 text-[16px] font-display font-semibold text-[var(--ink)] tabular-nums"
              />
            </label>
          </form>
        )}
      </Sheet>

      {/* PRODUCT EDITOR SHEET (2 Tabs: Details | Recipes) */}
      <Sheet
        open={editorOpen}
        onClose={closeEditor}
        title={editName || (editingProductId ? 'Edit product' : 'New product')}
        subtitle={
          editingProductId
            ? 'Edit product details or fine-tune its recipe, margins, and outage impact.'
            : 'Add a drink or pastry item and configure its base recipe.'
        }
        width="lg"
        footer={
          editorTab === 'RECIPES' && editingProductId ? (
            <div className="flex items-center justify-between gap-2.5 w-full">
              <Button
                variant="secondary"
                size="sm"
                onClick={handleDiscardEditorDraft}
              >
                Revert
              </Button>
              <div className="flex items-center gap-2.5">
                <Button variant="secondary" size="sm" onClick={closeEditor}>
                  Close
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={handleSaveRecipeOnly}
                >
                  Save recipe
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-end gap-2.5 w-full">
              <Button variant="secondary" size="sm" onClick={closeEditor}>
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                type="submit"
                form="product-editor-form"
              >
                Save product
              </Button>
            </div>
          )
        }
      >
        <div className="space-y-5">
          {/* 2-Tab Switcher inside Product Editor */}
          <div
            role="tablist"
            aria-label="Product editor sections"
            className="flex items-center gap-2 border-b border-[var(--line)] pb-3"
          >
            <button
              type="button"
              role="tab"
              aria-selected={editorTab === 'DETAILS'}
              onClick={() => setEditorTab('DETAILS')}
              className={`min-h-[40px] px-4 py-1.5 rounded-full text-[14px] font-medium cursor-pointer transition-colors ${
                editorTab === 'DETAILS'
                  ? 'bg-[var(--brand)] text-[var(--brand-ink)] alba-e1'
                  : 'bg-[var(--surface-2)] text-[var(--ink-2)] hover:text-[var(--ink)]'
              }`}
            >
              Details
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={editorTab === 'RECIPES'}
              onClick={() => setEditorTab('RECIPES')}
              className={`min-h-[40px] px-4 py-1.5 rounded-full text-[14px] font-medium cursor-pointer transition-colors ${
                editorTab === 'RECIPES'
                  ? 'bg-[var(--brand)] text-[var(--brand-ink)] alba-e1'
                  : 'bg-[var(--surface-2)] text-[var(--ink-2)] hover:text-[var(--ink)]'
              }`}
            >
              Recipes & margins
            </button>
          </div>

          {editorError && (
            <div className="rounded-[14px] bg-[var(--danger)]/15 px-4 py-3 text-[14px] font-medium text-[var(--danger)]">
              {editorError}
            </div>
          )}

          {recipeFeedback && (
            <div
              role="status"
              className="rounded-[14px] bg-[var(--brand-soft)] px-4 py-3 text-[14px] font-medium text-[var(--brand)]"
            >
              {recipeFeedback}
            </div>
          )}

          {restoredDraftNotice && (
            <div className="rounded-[14px] bg-[var(--surface-2)] px-4 py-3 text-[14px] text-[var(--ink)] flex items-center justify-between gap-3">
              <span>Restored draft from your earlier edits.</span>
              <Button
                variant="secondary"
                size="sm"
                onClick={handleDiscardEditorDraft}
              >
                Discard draft
              </Button>
            </div>
          )}

          {/* TAB 1: DETAILS */}
          {editorTab === 'DETAILS' && (
            <form
              id="product-editor-form"
              onSubmit={handleSaveProduct}
              className="space-y-5"
            >
              <label className="block space-y-1.5">
                <span className="text-[13px] font-medium text-[var(--ink-2)]">
                  Product name
                </span>
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => {
                    const nextName = e.target.value;
                    const nextSlug = !editingProductId
                      ? nextName
                          .toLowerCase()
                          .replace(/[^a-z0-9]+/g, '-')
                          .replace(/^-|-$/g, '')
                      : editSlug;
                    setEditName(nextName);
                    if (!editingProductId) setEditSlug(nextSlug);
                    persistProductDraft({ name: nextName, slug: nextSlug });
                  }}
                  className="w-full min-h-[44px] rounded-[14px] bg-[var(--surface)] border border-[var(--line)] px-3.5 py-2 text-[15px]"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-[13px] font-medium text-[var(--ink-2)]">
                  Menu link name
                </span>
                <input
                  type="text"
                  required
                  value={editSlug}
                  onChange={(e) => {
                    setEditSlug(e.target.value);
                    persistProductDraft({ slug: e.target.value });
                  }}
                  className="w-full min-h-[44px] rounded-[14px] bg-[var(--surface)] border border-[var(--line)] px-3.5 py-2 text-[15px]"
                />
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="block space-y-1.5">
                  <span className="text-[13px] font-medium text-[var(--ink-2)]">
                    Category
                  </span>
                  <select
                    value={editCategoryId}
                    onChange={(e) => {
                      const val = e.target.value as CategoryId;
                      setEditCategoryId(val);
                      persistProductDraft({ categoryId: val });
                    }}
                    className="w-full min-h-[44px] rounded-[14px] bg-[var(--surface)] border border-[var(--line)] px-3.5 py-2 text-[15px]"
                  >
                    {activeCategories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1.5">
                  <span className="text-[13px] font-medium text-[var(--ink-2)]">
                    Base price ($)
                  </span>
                  <input
                    type="number"
                    step="0.05"
                    min="0.10"
                    required
                    value={editPriceDollars}
                    onChange={(e) => {
                      setEditPriceDollars(e.target.value);
                      persistProductDraft({ priceDollars: e.target.value });
                    }}
                    className="w-full min-h-[44px] rounded-[14px] bg-[var(--surface)] border border-[var(--line)] px-3.5 py-2 text-[15px] tabular-nums"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="block space-y-1.5">
                  <span className="text-[13px] font-medium text-[var(--ink-2)]">
                    Preparation station
                  </span>
                  <select
                    value={editStation}
                    onChange={(e) => {
                      const val = e.target.value as StationCode;
                      setEditStation(val);
                      persistProductDraft({ station: val });
                    }}
                    className="w-full min-h-[44px] rounded-[14px] bg-[var(--surface)] border border-[var(--line)] px-3.5 py-2 text-[15px]"
                  >
                    <option value="BAR">Bar</option>
                    <option value="KITCHEN">Kitchen</option>
                  </select>
                </label>

                <label className="block space-y-1.5">
                  <span className="text-[13px] font-medium text-[var(--ink-2)]">
                    Prep time (seconds)
                  </span>
                  <input
                    type="number"
                    min="5"
                    max="1800"
                    required
                    value={editPrepSeconds}
                    onChange={(e) => {
                      setEditPrepSeconds(e.target.value);
                      persistProductDraft({ prepSeconds: e.target.value });
                    }}
                    className="w-full min-h-[44px] rounded-[14px] bg-[var(--surface)] border border-[var(--line)] px-3.5 py-2 text-[15px] tabular-nums"
                  />
                </label>
              </div>

              <label className="block space-y-1.5">
                <span className="text-[13px] font-medium text-[var(--ink-2)]">
                  Description (shown on guest menu)
                </span>
                <input
                  type="text"
                  value={editDescription}
                  onChange={(e) => {
                    setEditDescription(e.target.value);
                    persistProductDraft({ description: e.target.value });
                  }}
                  placeholder="Tasting notes or preparation style..."
                  className="w-full min-h-[44px] rounded-[14px] bg-[var(--surface)] border border-[var(--line)] px-3.5 py-2 text-[15px]"
                />
              </label>

              {/* Studio SVG DrinkArt Picker */}
              <div>
                <span className="mb-2 block text-[13px] font-medium text-[var(--ink-2)]">
                  Menu illustration
                </span>
                <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
                  {DRINK_ART_KEYS.map((key) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => {
                        setEditArtKey(key);
                        persistProductDraft({ artKey: key });
                      }}
                      className={`flex flex-col items-center gap-1.5 rounded-[14px] p-2.5 text-[13px] transition-all cursor-pointer ${
                        editArtKey === key
                          ? 'bg-[var(--brand-soft)] ring-1.5 ring-[var(--brand)] font-semibold text-[var(--ink)]'
                          : 'bg-[var(--surface)] text-[var(--ink-2)] hover:text-[var(--ink)]'
                      }`}
                    >
                      <DrinkArt artKey={key} size={34} />
                      <span className="w-full truncate text-center">{key}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Allergens */}
              <div>
                <span className="mb-2 block text-[13px] font-medium text-[var(--ink-2)]">
                  Allergens
                </span>
                <div className="flex flex-wrap gap-2">
                  {ALL_ALLERGENS.map((alg) => {
                    const checked = editAllergens.includes(alg);
                    return (
                      <label
                        key={alg}
                        className={`flex cursor-pointer items-center gap-2 rounded-[14px] px-3.5 py-2 text-[14px] transition-colors ${
                          checked
                            ? 'bg-[var(--brand-soft)] ring-1.5 ring-[var(--brand)] font-medium text-[var(--ink)]'
                            : 'bg-[var(--surface)] text-[var(--ink-2)]'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => {
                            const next = checked
                              ? editAllergens.filter((a) => a !== alg)
                              : [...editAllergens, alg];
                            setEditAllergens(next);
                            persistProductDraft({ allergens: next });
                          }}
                          className="accent-[var(--brand)]"
                        />
                        {alg}
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Linked Modifier Groups */}
              <div>
                <span className="mb-2 block text-[13px] font-medium text-[var(--ink-2)]">
                  Customization options
                </span>
                <div className="flex flex-wrap gap-2">
                  {state.modifierGroups.map((grp) => {
                    const checked = editLinkedGroupIds.includes(grp.id);
                    return (
                      <label
                        key={grp.id}
                        className={`flex cursor-pointer items-center gap-2 rounded-[14px] px-3.5 py-2 text-[14px] transition-colors ${
                          checked
                            ? 'bg-[var(--brand-soft)] ring-1.5 ring-[var(--brand)] font-medium text-[var(--ink)]'
                            : 'bg-[var(--surface)] text-[var(--ink-2)]'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => {
                            const next = checked
                              ? editLinkedGroupIds.filter((id) => id !== grp.id)
                              : [...editLinkedGroupIds, grp.id];
                            setEditLinkedGroupIds(next);
                            persistProductDraft({ linkedGroupIds: next });
                          }}
                          className="accent-[var(--brand)]"
                        />
                        {grp.name}
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Quiet Recipe Summary Callout linking to Recipes tab */}
              <div className="rounded-[20px] bg-[var(--surface)] p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <span className="text-[13px] font-medium text-[var(--ink-2)] block">
                    Recipe & gross margin (Medium)
                  </span>
                  <span className="text-[14px] text-[var(--ink)]">
                    Cost {formatCents(mediumRow?.costCents ?? 0)} · Margin{' '}
                    <strong>{mediumRow?.marginPercent ?? 0}%</strong> ·{' '}
                    {mediumRow?.servingsPossible ?? 0} servings possible
                  </span>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setEditorTab('RECIPES')}
                >
                  Open Recipes tab
                </Button>
              </div>

              <label className="flex items-center gap-2.5 text-[14px] font-medium cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={editIsActive}
                  onChange={(e) => {
                    setEditIsActive(e.target.checked);
                    persistProductDraft({ isActive: e.target.checked });
                  }}
                  className="h-4 w-4 accent-[var(--brand)]"
                />
                Active on menu
              </label>

              {/* Advanced collapsed section for Archive / Duplicate */}
              {editingProductId && (
                <div className="pt-3 border-t border-[var(--line)] space-y-3">
                  <button
                    type="button"
                    aria-expanded={showArchiveInEditor}
                    onClick={() => setShowArchiveInEditor((v) => !v)}
                    className="text-[14px] font-medium text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer"
                  >
                    {showArchiveInEditor ? 'Hide advanced ▴' : 'Advanced ▾'}
                  </button>

                  {showArchiveInEditor && (
                    <div className="p-4 rounded-[18px] bg-[var(--surface)] space-y-3">
                      <p className="text-[13px] text-[var(--ink-2)]">
                        Archiving hides this item from active POS and guest
                        menus while keeping past order reports intact.
                      </p>
                      <div className="flex flex-wrap items-center gap-2.5">
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={async () => {
                            const res = await api.duplicateProduct(
                              editingProductId
                            );
                            if (res.ok) {
                              closeEditor();
                              setBannerMessage({
                                tone: 'ok',
                                text: `Duplicated as "${res.data?.name}".`,
                              });
                            }
                          }}
                        >
                          Duplicate product
                        </Button>
                        <Button
                          variant="danger"
                          size="sm"
                          onClick={() => {
                            const target = state.products.find(
                              (p) => p.id === editingProductId
                            );
                            if (target) setArchiveConfirmProduct(target);
                          }}
                        >
                          Archive product
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </form>
          )}

          {/* TAB 2: RECIPES & MARGINS */}
          {editorTab === 'RECIPES' && (
            <div className="space-y-6">
              {/* Product Recipe Switcher when viewing existing catalog items */}
              {editingProductId && (
                <div className="rounded-[20px] bg-[var(--surface)] p-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-11 h-11 rounded-[14px] bg-[var(--raised)] flex items-center justify-center shrink-0">
                      <DrinkArt artKey={editArtKey} size={34} />
                    </div>
                    <div className="min-w-0">
                      <span className="text-[12px] text-[var(--muted)] block">
                        Editing recipe for
                      </span>
                      <span className="font-display font-semibold text-[15px] text-[var(--ink)] truncate block">
                        {editName}
                      </span>
                    </div>
                  </div>
                  <div className="w-full sm:w-56">
                    <label htmlFor="recipe-product-switcher" className="sr-only">
                      Select product recipe
                    </label>
                    <select
                      id="recipe-product-switcher"
                      value={editingProductId}
                      onChange={(e) => {
                        const next = activeProducts.find(
                          (p) => p.id === e.target.value
                        );
                        if (next) openEditProduct(next, 'RECIPES');
                      }}
                      className="w-full min-h-[42px] px-3 py-1.5 rounded-[12px] bg-[var(--raised)] border border-[var(--line)] text-[14px] text-[var(--ink)]"
                    >
                      {activeProducts.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              {/* Live Cost, Margin & Servings Strip */}
              <div
                data-explain="product-margin-readout"
                className="grid grid-cols-2 sm:grid-cols-4 gap-4 rounded-[20px] bg-[var(--surface)] p-5"
              >
                <div>
                  <span className="text-[12px] text-[var(--muted)] block">
                    Sell price (M)
                  </span>
                  <Numeral
                    value={mediumRow?.sellPriceCents ?? 0}
                    isCents
                    className="font-display font-semibold text-xl text-[var(--ink)] mt-1 block"
                  />
                </div>
                <div>
                  <span className="text-[12px] text-[var(--muted)] block">
                    Ingredient cost
                  </span>
                  <Numeral
                    value={mediumRow?.costCents ?? 0}
                    isCents
                    className="font-display font-semibold text-xl text-[var(--ink)] mt-1 block"
                  />
                </div>
                <div>
                  <span className="text-[12px] text-[var(--muted)] block">
                    Gross margin
                  </span>
                  <span
                    className={`font-display font-semibold text-xl mt-1 block tabular-nums ${
                      (mediumRow?.marginPercent ?? 0) < 55
                        ? 'text-[var(--warn)]'
                        : 'text-[var(--brand)]'
                    }`}
                  >
                    {mediumRow?.marginPercent ?? 0}%
                  </span>
                </div>
                <div data-explain="servings-possible">
                  <span className="text-[12px] text-[var(--muted)] block">
                    Servings left
                  </span>
                  <div className="flex items-center gap-2 mt-1">
                    <Numeral
                      value={mediumRow?.servingsPossible ?? 0}
                      className="font-display font-semibold text-xl text-[var(--ink)]"
                    />
                    <Marker
                      kind={
                        (mediumRow?.servingsPossible ?? 0) === 0
                          ? 'unavailable'
                          : (mediumRow?.servingsPossible ?? 0) <= 5
                          ? 'low'
                          : 'available'
                      }
                      label={
                        (mediumRow?.servingsPossible ?? 0) === 0
                          ? 'Out'
                          : (mediumRow?.servingsPossible ?? 0) <= 5
                          ? 'Low'
                          : 'Ready'
                      }
                    />
                  </div>
                </div>
              </div>

              {/* Base Recipe Ingredient Lines */}
              <div className="rounded-[20px] bg-[var(--surface)] p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-display text-[15px] font-semibold text-[var(--ink)]">
                      Base recipe ingredients (Medium 1.0×)
                    </h3>
                    <p className="text-[13px] text-[var(--muted)]">
                      Small scales liquid and coffee by 0.8×; Large scales by
                      1.25×.
                    </p>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      const used = new Set(
                        editRecipeLines.map((l) => l.ingredientId)
                      );
                      const candidate =
                        ingredientsList.find((ing) => !used.has(ing.id)) ||
                        ingredientsList[0];
                      if (!candidate) return;
                      const next = [
                        ...editRecipeLines,
                        {
                          ingredientId: candidate.id,
                          quantity: candidate.unit === 'pcs' ? 1 : 20,
                        },
                      ];
                      setEditRecipeLines(next);
                      persistProductDraft({ recipeLines: next });
                    }}
                  >
                    + Add ingredient
                  </Button>
                </div>

                <div className="divide-y divide-[var(--line)]">
                  {editRecipeLines.map((line, idx) => {
                    const ing = state.ingredients[line.ingredientId];
                    const lineCostCents = ing
                      ? Math.round(line.quantity * ing.costPerUnitCents)
                      : 0;
                    return (
                      <div
                        key={`${line.ingredientId}-${idx}`}
                        className="py-3 flex flex-wrap items-center gap-2.5 text-[14px]"
                      >
                        <select
                          aria-label={`Ingredient ${idx + 1}`}
                          value={line.ingredientId}
                          onChange={(e) => {
                            const nextId = e.target.value as IngredientId;
                            const next = editRecipeLines.map((l, i) =>
                              i === idx ? { ...l, ingredientId: nextId } : l
                            );
                            setEditRecipeLines(next);
                            persistProductDraft({ recipeLines: next });
                          }}
                          className="flex-1 min-w-[170px] min-h-[42px] rounded-[12px] border border-[var(--line)] bg-[var(--raised)] px-3 py-1.5 text-[var(--ink)]"
                        >
                          {ingredientsList.map((optIng) => (
                            <option key={optIng.id} value={optIng.id}>
                              {optIng.name} ({optIng.onHand} {optIng.unit} on
                              hand)
                            </option>
                          ))}
                        </select>

                        <div className="flex items-center gap-1.5">
                          <input
                            type="number"
                            min="1"
                            step={ing?.unit === 'pcs' ? 1 : 5}
                            aria-label={`Quantity for ${
                              ing?.name || line.ingredientId
                            }`}
                            value={line.quantity}
                            onChange={(e) => {
                              const qty = Math.max(
                                1,
                                parseInt(e.target.value || '1', 10)
                              );
                              const next = editRecipeLines.map((l, i) =>
                                i === idx ? { ...l, quantity: qty } : l
                              );
                              setEditRecipeLines(next);
                              persistProductDraft({ recipeLines: next });
                            }}
                            className="w-20 min-h-[42px] rounded-[12px] border border-[var(--line)] bg-[var(--raised)] px-3 py-1.5 text-right tabular-nums"
                          />
                          <span className="w-8 text-[13px] text-[var(--muted)]">
                            {ing?.unit || ''}
                          </span>
                        </div>

                        <span className="text-[13px] text-[var(--muted)] tabular-nums">
                          {formatCents(lineCostCents)}
                        </span>

                        {editRecipeLines.length > 1 && (
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={`Remove ${ing?.name || 'ingredient'}`}
                            onClick={() => {
                              const next = editRecipeLines.filter(
                                (_, i) => i !== idx
                              );
                              setEditRecipeLines(next);
                              persistProductDraft({ recipeLines: next });
                            }}
                          >
                            Remove
                          </Button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Size Scaling Cost & Margin Matrix */}
              <div
                data-explain="recipe-cost-and-margin"
                className="rounded-[20px] bg-[var(--surface)] overflow-hidden"
              >
                <div className="px-4 py-3 border-b border-[var(--line)]">
                  <h3 className="font-display font-semibold text-[15px] text-[var(--ink)]">
                    Size scaling · Cost & margin
                  </h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-[13px]">
                    <thead>
                      <tr className="border-b border-[var(--line)] text-[var(--muted)] bg-[var(--raised)]/60">
                        <th className="py-2.5 px-4 font-medium">Size</th>
                        <th className="py-2.5 px-3 text-right font-medium">
                          Sell
                        </th>
                        <th className="py-2.5 px-3 text-right font-medium">
                          Cost
                        </th>
                        <th className="py-2.5 px-3 text-right font-medium">
                          Margin
                        </th>
                        <th className="py-2.5 px-4 text-right font-medium">
                          Servings
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--line)]">
                      {recipeMatrix.sizeBreakdowns.map((sz) => (
                        <tr key={sz.size}>
                          <td className="py-2.5 px-4 font-display font-semibold text-[var(--ink)]">
                            {sz.size}
                          </td>
                          <td className="py-2.5 px-3 text-right text-[var(--ink)] tabular-nums">
                            {formatCents(sz.sellPriceCents)}
                          </td>
                          <td className="py-2.5 px-3 text-right text-[var(--ink-2)] tabular-nums">
                            {formatCents(sz.costCents)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-display font-semibold tabular-nums">
                            <span
                              className={
                                sz.marginPercent < 55
                                  ? 'text-[var(--warn)]'
                                  : 'text-[var(--brand)]'
                              }
                            >
                              {sz.marginPercent}%
                            </span>
                          </td>
                          <td className="py-2.5 px-4 text-right font-semibold text-[var(--ink)] tabular-nums">
                            {sz.servingsPossible}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Milk Substitution Margin Impact */}
              {recipeMatrix.milkVariations.length > 0 && (
                <div className="rounded-[20px] bg-[var(--surface)] overflow-hidden">
                  <div className="px-4 py-3 border-b border-[var(--line)]">
                    <h3 className="font-display font-semibold text-[15px] text-[var(--ink)]">
                      Milk substitution margin impact (Medium)
                    </h3>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-[13px]">
                      <thead>
                        <tr className="border-b border-[var(--line)] text-[var(--muted)] bg-[var(--raised)]/60">
                          <th className="py-2.5 px-4 font-medium">Milk</th>
                          <th className="py-2.5 px-3 text-right font-medium">
                            Price
                          </th>
                          <th className="py-2.5 px-3 text-right font-medium">
                            Cost
                          </th>
                          <th className="py-2.5 px-3 text-right font-medium">
                            Margin
                          </th>
                          <th className="py-2.5 px-4 text-right font-medium">
                            Servings
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--line)]">
                        {recipeMatrix.milkVariations.map((mv) => (
                          <tr key={mv.optionId}>
                            <td className="py-2.5 px-4 font-medium text-[var(--ink)]">
                              {mv.optionName}
                            </td>
                            <td className="py-2.5 px-3 text-right tabular-nums">
                              {formatCents(mv.sellPriceCents)}
                            </td>
                            <td className="py-2.5 px-3 text-right text-[var(--ink-2)] tabular-nums">
                              {formatCents(mv.costCents)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-display font-semibold text-[var(--brand)] tabular-nums">
                              {mv.marginPercent}%
                            </td>
                            <td className="py-2.5 px-4 text-right font-semibold tabular-nums">
                              {mv.servingsPossible}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* "What breaks if..." Ingredient Outage Simulator */}
              <div
                data-explain="recipe-what-breaks-if"
                className="rounded-[20px] bg-[var(--surface)] p-5 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="font-display font-semibold text-[15px] text-[var(--ink)]">
                      What breaks if an ingredient runs out?
                    </h3>
                    <p className="text-[13px] text-[var(--muted)]">
                      Preview which menu items go offline vs stay orderable via
                      substitution.
                    </p>
                  </div>
                  <div className="w-full sm:w-56">
                    <label htmlFor="outage-sim-ingredient" className="sr-only">
                      Simulate ingredient out of stock
                    </label>
                    <select
                      id="outage-sim-ingredient"
                      value={outageSimIngredientId}
                      onChange={(e) =>
                        setOutageSimIngredientId(e.target.value as IngredientId)
                      }
                      className="w-full min-h-[40px] px-3 py-1.5 rounded-[12px] bg-[var(--raised)] border border-[var(--line)] text-[13px] text-[var(--ink)]"
                    >
                      {ingredientsList.map((ing) => (
                        <option key={ing.id} value={ing.id}>
                          If {ing.name} hits 0
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {outageSimulation && (
                  <div className="space-y-3 text-[13px]">
                    <div className="grid grid-cols-3 gap-3 rounded-[14px] bg-[var(--raised)] p-3.5">
                      <div>
                        <span className="text-[var(--muted)] block">
                          Unavailable items
                        </span>
                        <strong className="font-display text-lg text-[var(--danger)]">
                          {outageSimulation.totalProductsUnavailable}
                        </strong>
                      </div>
                      <div>
                        <span className="text-[var(--muted)] block">
                          Milk-swap only
                        </span>
                        <strong className="font-display text-lg text-[var(--warn)]">
                          {outageSimulation.milkSwapOnlyProducts.length}
                        </strong>
                      </div>
                      <div>
                        <span className="text-[var(--muted)] block">
                          Disabled options
                        </span>
                        <strong className="font-display text-lg text-[var(--ink)]">
                          {outageSimulation.totalOptionsUnavailable}
                        </strong>
                      </div>
                    </div>

                    {outageSimulation.unavailableProducts.length > 0 && (
                      <div className="space-y-1">
                        <span className="font-medium text-[var(--danger)] block">
                          Blocked menu items:
                        </span>
                        <p className="text-[var(--ink-2)]">
                          {outageSimulation.unavailableProducts
                            .map((p) => p.productName)
                            .join(', ')}
                        </p>
                      </div>
                    )}

                    {outageSimulation.milkSwapOnlyProducts.length > 0 && (
                      <div className="space-y-1">
                        <span className="font-medium text-[var(--warn)] block">
                          Orderable with alternative milk:
                        </span>
                        <p className="text-[var(--ink-2)]">
                          {outageSimulation.milkSwapOnlyProducts
                            .map((p) => p.productName)
                            .join(', ')}
                        </p>
                      </div>
                    )}

                    {outageSimulation.unavailableProducts.length === 0 &&
                      outageSimulation.milkSwapOnlyProducts.length === 0 &&
                      outageSimulation.affectedOptions.length === 0 && (
                        <p className="text-[var(--muted)]">
                          No active products or options depend directly on{' '}
                          {outageSimulation.ingredientName}.
                        </p>
                      )}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </Sheet>

      {/* Archive confirmation Dialog */}
      <Dialog
        open={Boolean(archiveConfirmProduct)}
        onClose={() => setArchiveConfirmProduct(null)}
        title={
          archiveConfirmProduct
            ? `Archive "${archiveConfirmProduct.name}"?`
            : 'Archive product?'
        }
        description="Archived products no longer appear on the counter or guest menu. You can restore them anytime from the Archived filter."
        confirmLabel="Archive product"
        cancelLabel="Cancel"
        variant="danger"
        onConfirm={async () => {
          if (!archiveConfirmProduct) return;
          await api.archiveProduct(archiveConfirmProduct.id);
          clearFormDraft(draftKeyFor(archiveConfirmProduct.id));
          setBannerMessage({
            tone: 'warn',
            text: `Archived "${archiveConfirmProduct.name}".`,
          });
          setArchiveConfirmProduct(null);
          closeEditor();
        }}
      />
    </div>
  );
};
