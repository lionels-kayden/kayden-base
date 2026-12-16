"use client";

import { useState, useCallback, useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { RefreshCw, Copy, Check, ShieldCheck, Key } from "lucide-react";
import { toast } from "sonner";

interface PasswordGeneratorProps {
  onSelectPassword?: (password: string) => void;
}

const UPPERCASE_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const LOWERCASE_CHARS = "abcdefghijklmnopqrstuvwxyz";
const NUMBER_CHARS = "0123456789";
const SYMBOL_CHARS = "!@#$%^&*()_+-=[]{}|;:,.<>?";
const AMBIGUOUS_REGEX = /[0Oo1lI|]/g;

function secureRandomInt(max: number): number {
  if (max <= 1) return 0;
  if (typeof window !== "undefined" && window.crypto?.getRandomValues) {
    const limit = Math.floor(0x100000000 / max) * max;
    const buf = new Uint32Array(1);
    while (true) {
      window.crypto.getRandomValues(buf);
      if (buf[0] < limit) {
        return buf[0] % max;
      }
    }
  }
  return Math.floor(Math.random() * max);
}

function buildCharacterPools(opts: {
  useUppercase: boolean;
  useLowercase: boolean;
  useNumbers: boolean;
  useSymbols: boolean;
  excludeAmbiguous: boolean;
}): { pools: string[]; combined: string } {
  const filterAmbiguous = (s: string) =>
    opts.excludeAmbiguous ? s.replace(AMBIGUOUS_REGEX, "") : s;

  const pools: string[] = [];
  if (opts.useUppercase) pools.push(filterAmbiguous(UPPERCASE_CHARS));
  if (opts.useLowercase) pools.push(filterAmbiguous(LOWERCASE_CHARS));
  if (opts.useNumbers) pools.push(filterAmbiguous(NUMBER_CHARS));
  if (opts.useSymbols) pools.push(filterAmbiguous(SYMBOL_CHARS));

  const nonEmptyPools = pools.filter((p) => p.length > 0);
  if (nonEmptyPools.length === 0) {
    const fallbackLower = filterAmbiguous(LOWERCASE_CHARS);
    const fallbackNum = filterAmbiguous(NUMBER_CHARS);
    return {
      pools: [fallbackLower, fallbackNum].filter((p) => p.length > 0),
      combined: fallbackLower + fallbackNum,
    };
  }

  return {
    pools: nonEmptyPools,
    combined: nonEmptyPools.join(""),
  };
}

export function PasswordGenerator({ onSelectPassword }: PasswordGeneratorProps) {
  const [length, setLength] = useState(20);
  const [useUppercase, setUseUppercase] = useState(true);
  const [useLowercase, setUseLowercase] = useState(true);
  const [useNumbers, setUseNumbers] = useState(true);
  const [useSymbols, setUseSymbols] = useState(true);
  const [excludeAmbiguous, setExcludeAmbiguous] = useState(true);
  const [generatedPassword, setGeneratedPassword] = useState("");
  const [copied, setCopied] = useState(false);

  const generate = useCallback(() => {
    const { pools, combined } = buildCharacterPools({
      useUppercase,
      useLowercase,
      useNumbers,
      useSymbols,
      excludeAmbiguous,
    });

    const charsOut: string[] = [];
    // Guarantee at least one character from each enabled pool
    for (const pool of pools) {
      if (charsOut.length < length) {
        charsOut.push(pool[secureRandomInt(pool.length)]);
      }
    }
    // Fill remaining length from combined pool with unbiased CSPRNG
    while (charsOut.length < length) {
      charsOut.push(combined[secureRandomInt(combined.length)]);
    }
    // CSPRNG Fisher-Yates shuffle
    for (let i = charsOut.length - 1; i > 0; i--) {
      const j = secureRandomInt(i + 1);
      [charsOut[i], charsOut[j]] = [charsOut[j], charsOut[i]];
    }

    setGeneratedPassword(charsOut.join(""));
  }, [length, useUppercase, useLowercase, useNumbers, useSymbols, excludeAmbiguous]);

  useEffect(() => {
    generate();
  }, [generate]);

  const clipboardClearTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (clipboardClearTimerRef.current) {
        clearTimeout(clipboardClearTimerRef.current);
      }
    };
  }, []);

  const handleCopy = async () => {
    if (!generatedPassword) return;
    const copiedValue = generatedPassword;
    try {
      await navigator.clipboard.writeText(copiedValue);
      setCopied(true);
      toast.success("Đã sao chép mật khẩu! Clipboard sẽ tự động xóa sau 30 giây.");
      setTimeout(() => setCopied(false), 3000);

      if (clipboardClearTimerRef.current) {
        clearTimeout(clipboardClearTimerRef.current);
      }
      clipboardClearTimerRef.current = setTimeout(async () => {
        try {
          const current = await navigator.clipboard.readText();
          if (current === copiedValue) {
            await navigator.clipboard.writeText("");
          }
        } catch {
          if (typeof document !== "undefined" && document.hasFocus()) {
            await navigator.clipboard.writeText("").catch(() => {});
          }
        }
      }, 30_000);
    } catch {
      toast.error("Không thể sao chép vào Clipboard.");
    }
  };

  const handleUse = () => {
    if (onSelectPassword && generatedPassword) {
      onSelectPassword(generatedPassword);
      toast.success("Đã áp dụng mật khẩu sinh tự động!");
    }
  };

  // Calculate exact entropy from actual filtered character pool size
  const { combined } = buildCharacterPools({
    useUppercase,
    useLowercase,
    useNumbers,
    useSymbols,
    excludeAmbiguous,
  });
  const poolSize = Math.max(2, combined.length);
  const entropyBits = Math.round(length * Math.log2(poolSize));

  let strengthLabel = "Yếu";
  let strengthColor = "text-rose-500";
  let strengthBg = "bg-rose-500";
  if (entropyBits >= 90) {
    strengthLabel = "Cực mạnh (Chuẩn quân đội)";
    strengthColor = "text-emerald-500";
    strengthBg = "bg-emerald-500";
  } else if (entropyBits >= 70) {
    strengthLabel = "Mạnh";
    strengthColor = "text-emerald-500";
    strengthBg = "bg-emerald-500";
  } else if (entropyBits >= 50) {
    strengthLabel = "Trung bình";
    strengthColor = "text-amber-500";
    strengthBg = "bg-amber-500";
  }

  return (
    <div className="space-y-4 rounded-xl border bg-card/60 p-4 shadow-sm backdrop-blur-sm">
      <div className="flex items-center justify-between">
        <h4 className="text-xs font-semibold uppercase tracking-wider text-primary flex items-center space-x-1.5">
          <Key className="h-3.5 w-3.5" />
          <span>Bộ tạo mật khẩu Entropy cao</span>
        </h4>
        <span className={`text-xs font-bold ${strengthColor}`}>
          {strengthLabel} ({entropyBits} bits)
        </span>
      </div>

      {/* Generated Password Box */}
      <div className="relative flex items-center">
        <Input
          readOnly
          value={generatedPassword}
          className="font-mono text-sm tracking-wider pr-20 bg-muted/60"
        />
        <div className="absolute right-1 flex items-center space-x-1">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-7 w-7 text-muted-foreground hover:text-foreground"
            onClick={generate}
            title="Sinh mật khẩu mới"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-7 w-7 text-muted-foreground hover:text-foreground"
            onClick={handleCopy}
            title="Sao chép"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
          </Button>
        </div>
      </div>

      {/* Entropy strength bar */}
      <div className="w-full bg-muted h-1.5 rounded-full overflow-hidden">
        <div
          className={`h-full ${strengthBg} transition-all duration-300`}
          style={{ width: `${Math.min(100, Math.max(15, (entropyBits / 100) * 100))}%` }}
        />
      </div>

      {/* Controls */}
      <div className="space-y-3 pt-1 text-xs">
        <div className="flex items-center justify-between">
          <Label className="text-xs">Độ dài mật khẩu: <span className="font-bold">{length}</span> ký tự</Label>
          <input
            type="range"
            min={12}
            max={64}
            value={length}
            onChange={(e) => setLength(Number(e.target.value))}
            className="w-36 accent-primary"
          />
        </div>

        <div className="grid grid-cols-2 gap-2 pt-1">
          <div className="flex items-center justify-between rounded-lg border p-2 bg-background/50">
            <span>Chữ hoa (A-Z)</span>
            <Switch checked={useUppercase} onCheckedChange={setUseUppercase} />
          </div>
          <div className="flex items-center justify-between rounded-lg border p-2 bg-background/50">
            <span>Chữ thường (a-z)</span>
            <Switch checked={useLowercase} onCheckedChange={setUseLowercase} />
          </div>
          <div className="flex items-center justify-between rounded-lg border p-2 bg-background/50">
            <span>Chữ số (0-9)</span>
            <Switch checked={useNumbers} onCheckedChange={setUseNumbers} />
          </div>
          <div className="flex items-center justify-between rounded-lg border p-2 bg-background/50">
            <span>Ký tự đặc biệt (!@#$)</span>
            <Switch checked={useSymbols} onCheckedChange={setUseSymbols} />
          </div>
        </div>

        <div className="flex items-center justify-between rounded-lg border p-2 bg-background/50">
          <span className="text-[11px] text-muted-foreground">
            Loại bỏ ký tự dễ nhầm lẫn (0, O, 1, l, I)
          </span>
          <Switch
            checked={excludeAmbiguous}
            onCheckedChange={setExcludeAmbiguous}
          />
        </div>
      </div>

      {onSelectPassword && (
        <Button
          type="button"
          size="sm"
          className="w-full text-xs space-x-1"
          onClick={handleUse}
        >
          <ShieldCheck className="h-3.5 w-3.5" />
          <span>Áp dụng mật khẩu này vào biểu mẫu</span>
        </Button>
      )}
    </div>
  );
}

