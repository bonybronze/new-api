/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
import { ChevronRight, Copy, Crown, Lock } from "lucide-react";
import { memo } from "react";
import { useTranslation } from "@/hooks/use-user-display-translation";

import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { StatusBadge } from "@/components/status-badge";
import { useCopyToClipboard } from "@/hooks/use-copy-to-clipboard";
import { getLobeIcon } from "@/lib/lobe-icon";
import { cn } from "@/lib/utils";
import { formatCurrencyFromUSD } from "@/lib/user-display-currency";

import { DEFAULT_TOKEN_UNIT } from "../constants";
import {
  getDynamicDisplayGroupRatio,
  getDynamicPricingSummary,
} from "../lib/dynamic-price";
import { parseTags } from "../lib/filters";
import { getVisibleModelGroups, isTokenBasedModel } from "../lib/model-helpers";
import {
  formatDoubaoOutputPrice,
  formatPrice,
  formatRequestPrice,
} from "../lib/price";
import type { PricingModel, TokenUnit } from "../types";
import { ModelDescription } from "./model-description";
import { ModelPerfBadge, type ModelPerfBadgeData } from "./model-perf-badge";

export interface ModelCardProps {
  model: PricingModel;
  onClick: () => void;
  priceRate?: number;
  usdExchangeRate?: number;
  tokenUnit?: TokenUnit;
  showRechargePrice?: boolean;
  perf?: ModelPerfBadgeData;
  usableGroup?: Record<
    string,
    { desc: string; ratio: number; authorized?: boolean }
  >;
}

export const ModelCard = memo(function ModelCard(props: ModelCardProps) {
  const { t, i18n } = useTranslation();
  const { copyToClipboard } = useCopyToClipboard();
  const tokenUnit = props.tokenUnit ?? DEFAULT_TOKEN_UNIT;
  const priceRate = props.priceRate ?? 1;
  const usdExchangeRate = props.usdExchangeRate ?? 1;
  const showRechargePrice = props.showRechargePrice ?? false;
  const isTokenBased = isTokenBasedModel(props.model);
  const hasDoubaoVideoPricing =
    (props.model.doubao_video_output_pricing?.length ?? 0) > 0;
  const isRecommended = props.model.recommended === 1;
  const hasSeedAudioPricing = Boolean(props.model.seedaudio_pricing);
  const requestPriceUnitLabel =
    props.model.request_price_display_unit === "second" ? "s" : t("request");
  const tokenUnitLabel = tokenUnit === "K" ? "1K" : "1M";
  const tags = parseTags(props.model.tags);
  const groups = props.usableGroup
    ? getVisibleModelGroups(props.model, props.usableGroup)
    : props.model.enable_groups || [];
  const seedAudioGroupRatio = groups.reduce((minRatio, group) => {
    const types = props.model.group_channel_types?.[group] ?? [];
    const ratio = props.model.group_ratio?.[group];
    return types.includes(61) && ratio !== undefined ? Math.min(minRatio, ratio) : minRatio;
  }, Number.POSITIVE_INFINITY);
  const lockedGroups = new Set(
    groups.filter((group) => props.usableGroup?.[group]?.authorized === false),
  );
  const visibleGroups = groups.length > 3 ? groups.slice(0, 2) : groups;
  const hiddenGroups = groups.slice(visibleGroups.length);
  const modelIconKey = props.model.icon || props.model.vendor_icon;
  const modelIcon = modelIconKey ? getLobeIcon(modelIconKey, 28) : null;
  const initial = props.model.model_name?.charAt(0).toUpperCase() || "?";
  const isDynamicPricing =
    props.model.billing_mode === "tiered_expr" &&
    Boolean(props.model.billing_expr);
  const hasCachedPrice = isTokenBased && props.model.cache_ratio != null;
  const dynamicSummary = isDynamicPricing
    ? getDynamicPricingSummary(props.model, {
        tokenUnit,
        showRechargePrice,
        priceRate,
        usdExchangeRate,
        groupRatioMultiplier: getDynamicDisplayGroupRatio(props.model),
      })
    : null;
  const doubaoBaseGroupRatio = hasDoubaoVideoPricing
    ? groups.reduce((minRatio, group) => {
        const ratio = props.model.group_ratio?.[group];
        return ratio !== undefined ? Math.min(minRatio, ratio) : minRatio;
      }, Number.POSITIVE_INFINITY)
    : 1;

  let priceDetails: React.ReactNode;
  if (dynamicSummary) {
    if (dynamicSummary.isSpecialExpression) {
      priceDetails = (
        <span className="min-w-0">
          <span className="text-amber-700 dark:text-amber-300">
            {t("Special billing expression")}
          </span>
          <code className="text-muted-foreground/70 mt-0.5 line-clamp-1 block font-mono text-[11px] break-all">
            {dynamicSummary.rawExpression}
          </code>
        </span>
      );
    } else if (dynamicSummary.primaryEntries.length > 0) {
      priceDetails = (
        <>
          {dynamicSummary.primaryEntries.map((entry) => (
            <span
              key={entry.key}
              className="text-muted-foreground whitespace-nowrap"
            >
              {t(entry.shortLabel)}{" "}
              <span className="text-foreground font-mono font-semibold">
                {entry.formatted}
              </span>
              /{tokenUnitLabel}
            </span>
          ))}
        </>
      );
    } else {
      priceDetails = (
        <span className="text-muted-foreground text-xs">
          {t("Dynamic Pricing")}
        </span>
      );
    }
  } else if (hasSeedAudioPricing) {
    priceDetails = (
      <span className="text-muted-foreground whitespace-nowrap">
        {t("Audio generation")}{" "}
        <span className="text-foreground font-mono font-semibold">
          {formatCurrencyFromUSD(
            ((props.model.seedaudio_pricing?.audio_generation ?? 0) *
              (Number.isFinite(seedAudioGroupRatio) ? seedAudioGroupRatio : 1) *
              (showRechargePrice ? priceRate : 1)) /
              Math.max(usdExchangeRate, 0.000001),
            { digitsLarge: 4, digitsSmall: 6, abbreviate: false },
          )}
        </span>
        /{t("minute")}
      </span>
    );
  } else if (hasDoubaoVideoPricing) {
    priceDetails = (
      <span className="text-muted-foreground whitespace-nowrap">
        {t("Output price")}{" "}
        <span className="text-foreground font-mono font-semibold">
          {formatDoubaoOutputPrice(
            props.model,
            tokenUnit,
            Number.isFinite(doubaoBaseGroupRatio) ? doubaoBaseGroupRatio : 1,
            1,
            showRechargePrice,
            priceRate,
            usdExchangeRate,
          )}
        </span>
        /{tokenUnitLabel}
      </span>
    );
  } else if (isTokenBased) {
    priceDetails = (
      <>
        <span className="text-muted-foreground whitespace-nowrap">
          {t("Input")}{" "}
          <span className="text-foreground font-mono font-semibold">
            {formatPrice(
              props.model,
              "input",
              tokenUnit,
              showRechargePrice,
              priceRate,
              usdExchangeRate,
            )}
          </span>
          /{tokenUnitLabel}
        </span>
        <span className="text-muted-foreground whitespace-nowrap">
          {t("Output")}{" "}
          <span className="text-foreground font-mono font-semibold">
            {formatPrice(
              props.model,
              "output",
              tokenUnit,
              showRechargePrice,
              priceRate,
              usdExchangeRate,
            )}
          </span>
          /{tokenUnitLabel}
        </span>
        {hasCachedPrice && (
          <span className="text-muted-foreground/60 whitespace-nowrap">
            {t("Cached")}{" "}
            <span className="font-mono">
              {formatPrice(
                props.model,
                "cache",
                tokenUnit,
                showRechargePrice,
                priceRate,
                usdExchangeRate,
              )}
            </span>
          </span>
        )}
      </>
    );
  } else {
    priceDetails = (
      <span className="text-muted-foreground whitespace-nowrap">
        <span className="text-foreground font-mono font-semibold">
          {formatRequestPrice(
            props.model,
            showRechargePrice,
            priceRate,
            usdExchangeRate,
            true,
          )}
        </span>{" "}
        / {requestPriceUnitLabel}
      </span>
    );
  }

  const bottomTags = tags.slice(0, 2);
  const hiddenCount = Math.max(tags.length - 2, 0);
  const description = i18n.resolvedLanguage?.toLowerCase().startsWith("zh")
    ? props.model.description
    : props.model.description_en ||
      (hasSeedAudioPricing
        ? t("SeedAudio 1.5 audio generation and processing model")
        : props.model.description);
  const modelName = props.model.model_name || "";
  const descriptionText = description || t("No description available.");

  const handleCopy = (e: React.MouseEvent) => {
    e.stopPropagation();
    copyToClipboard(props.model.model_name || "");
  };

  return (
    <div
      className={cn(
        "group relative flex min-h-[188px] flex-col overflow-hidden rounded-lg border bg-background/90 p-3 shadow-sm transition-all duration-200 sm:p-4",
        "before:pointer-events-none before:absolute before:inset-x-0 before:top-0 before:h-px before:bg-gradient-to-r before:from-transparent before:via-foreground/20 before:to-transparent",
        "hover:-translate-y-0.5 hover:border-foreground/20 hover:bg-background hover:shadow-md",
        isRecommended &&
          "border-amber-300/80 bg-amber-50/25 shadow-amber-950/5 before:via-amber-500/70 hover:border-amber-400/80 dark:border-amber-500/35 dark:bg-amber-950/10",
      )}
    >
      {isRecommended && (
        <div
          className="absolute top-0 right-0 z-10 flex h-8 w-9 items-center justify-center rounded-bl-lg border-b border-l border-amber-300/80 bg-amber-400 text-amber-950 shadow-sm dark:border-amber-400/30 dark:bg-amber-400 dark:text-amber-950"
          title={t("Recommended")}
          aria-label={t("Recommended")}
        >
          <Crown className="size-4 fill-current" aria-hidden="true" />
        </div>
      )}

      {/* Header: icon + name + price + actions */}
      <div
        className={cn(
          "flex items-start justify-between gap-2.5",
          isRecommended && "pr-7",
        )}
      >
        <div className="flex min-w-0 items-start gap-2.5">
          <div className="bg-muted/40 ring-border/60 flex size-9 shrink-0 items-center justify-center rounded-lg ring-1 sm:size-10">
            {modelIcon || (
              <span className="text-muted-foreground text-sm font-bold">
                {initial}
              </span>
            )}
          </div>
          <div className="min-w-0">
            <Tooltip>
              <TooltipTrigger
                render={
                  <h3
                    tabIndex={0}
                    className="text-foreground truncate font-mono text-[14px] leading-tight font-bold sm:text-[15px]"
                  />
                }
              >
                {modelName}
              </TooltipTrigger>
              <TooltipContent className="max-w-sm font-mono text-left text-[11px] break-all">
                {modelName}
              </TooltipContent>
            </Tooltip>
            <div className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs sm:gap-x-2.5">
              {priceDetails}
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={props.onClick}
            className="text-muted-foreground hover:text-foreground hover:bg-muted bg-background/70 inline-flex h-7 items-center gap-1 rounded-md border px-2 text-xs transition-colors"
          >
            {t("Details")}
            <ChevronRight className="size-3.5" />
          </button>
          <button
            type="button"
            onClick={handleCopy}
            className="text-muted-foreground hover:text-foreground hover:bg-muted bg-background/70 flex size-7 items-center justify-center rounded-md border transition-colors"
            title={t("Copy")}
          >
            <Copy className="size-3.5" />
          </button>
        </div>
      </div>

      {/* Description */}
      <Tooltip>
        <TooltipTrigger
          render={
            <p
              tabIndex={0}
              className="text-muted-foreground mt-3 line-clamp-2 flex-1 whitespace-pre-line text-[13px] leading-relaxed sm:min-h-[2.45rem]"
            />
          }
        >
          <ModelDescription text={descriptionText} />
        </TooltipTrigger>
        <TooltipContent className="max-w-sm text-left">
          <p className="max-h-60 overflow-y-auto whitespace-pre-line break-words leading-relaxed">
            <ModelDescription text={descriptionText} />
          </p>
        </TooltipContent>
      </Tooltip>

      {/* Footer: left metadata and right performance summary share row alignment */}
      <div className="border-border/60 mt-3 grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-2 gap-y-1 border-t pt-3">
        <div className="flex min-w-0 flex-col items-start gap-y-1">
          {visibleGroups.map((group) => (
            <span
              key={group}
              title={group}
              className="border-border/70 bg-muted/45 text-muted-foreground inline-flex max-w-full items-center rounded-md border px-1.5 py-0.5 text-[11px] leading-4 font-medium whitespace-normal break-words"
            >
              {lockedGroups.has(group) && (
                <Lock className="mr-1 inline size-3" aria-hidden="true" />
              )}
              {group}
            </span>
          ))}
          {hiddenGroups.length > 0 && (
            <span
              title={hiddenGroups.join("\n")}
              aria-label={t("More groups: {{groups}}", {
                groups: hiddenGroups.join(', '),
              })}
              className="border-border/70 bg-muted/45 text-muted-foreground inline-flex max-w-full items-center rounded-md border px-1.5 py-0.5 text-[11px] leading-4 font-medium"
            >
              +{hiddenGroups.length}
            </span>
          )}
          {isDynamicPricing && (
            <StatusBadge
              label={t("Dynamic Pricing")}
              variant="warning"
              copyable={false}
              size="sm"
            />
          )}
        </div>
        <ModelPerfBadge perf={props.perf} className="row-span-2 self-start" />

        <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-0.5 sm:gap-x-3 sm:gap-y-1">
          {bottomTags.map((item) => (
            <span key={item} className="text-muted-foreground/70 text-xs">
              {item}
            </span>
          ))}
          <span className="text-muted-foreground/50 text-xs">
            {tokenUnitLabel}
          </span>
          {hiddenCount > 0 && (
            <span className="text-muted-foreground/40 text-xs">
              +{hiddenCount}
            </span>
          )}
        </div>
      </div>
    </div>
  );
});
