import { motion } from 'framer-motion';
import { Copy, Download, Share2, Check, FileText } from 'lucide-react';
import { useState } from 'react';
import { Button } from './Button';
import { useToast } from './Toast';
import { cn } from '@/utils/cn';

interface OutputCardProps {
  title: string;
  icon?: any;
  content: string | React.ReactNode;
  copyText?: string;
  onDownload?: () => void;
  className?: string;
  empty?: boolean;
  emptyText?: string;
}

export function OutputCard({
  title,
  icon: Icon = FileText,
  content,
  copyText,
  onDownload,
  className,
  empty,
  emptyText = 'Results will appear here...',
}: OutputCardProps) {
  const [copied, setCopied] = useState(false);
  const { showToast } = useToast();

  const resolvedCopyText = typeof content === 'string' ? content : copyText;

  const handleCopy = async () => {
    if (!resolvedCopyText) return;

    const success = () => {
      setCopied(true);
      showToast('success', 'Copied to clipboard');
      setTimeout(() => setCopied(false), 2000);
    };

    if (navigator.clipboard && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(resolvedCopyText);
        success();
      } catch {
        showToast('error', 'Failed to copy using clipboard API');
      }
    } else {
      // Fallback for non-secure contexts (HTTP)
      try {
        const textArea = document.createElement('textarea');
        textArea.value = resolvedCopyText;
        // Move outside screen to make it invisible
        textArea.style.position = 'absolute';
        textArea.style.left = '-999999px';
        document.body.appendChild(textArea);
        textArea.select();
        
        const successful = document.execCommand('copy');
        document.body.removeChild(textArea);
        
        if (successful) {
          success();
        } else {
          showToast('error', 'Browser blocked copying');
        }
      } catch {
        showToast('error', 'Failed to copy text');
      }
    }
  };

  const handleShare = () => {
    if (navigator.share && resolvedCopyText) {
      navigator.share({
        title: `DocuShrink - ${title}`,
        text: resolvedCopyText,
      }).catch(() => {});
    } else {
      showToast('info', 'Sharing is not supported on this browser');
    }
  };

  return (
    <div className={cn(
      "glass rounded-[2rem] p-6 min-h-[400px] flex flex-col hover:shadow-2xl transition-all duration-500 relative overflow-hidden group border-white/10 dark:border-white/5 bg-white/5",
      className
    )}>
      {/* Decorative Gradient Glow */}
      <div className="absolute top-0 right-0 w-64 h-64 bg-accent/5 blur-[100px] rounded-full -mr-32 -mt-32 group-hover:bg-accent/10 transition-colors duration-700 pointer-events-none" />

      {/* Header */}
      <div className="flex items-center justify-between mb-8 relative z-10">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-accent/10 flex items-center justify-center text-accent">
            <Icon className="w-5 h-5" aria-hidden="true" />
          </div>
          <h3 className="font-outfit font-bold text-slate-800 dark:text-white tracking-tight">
            {title}
          </h3>
        </div>

        {!empty && (
          <div className="flex gap-2">
            <Button size="sm" variant="ghost" onClick={handleCopy} className="rounded-xl w-10 h-10 p-0" aria-label={copied ? 'Copied' : 'Copy to clipboard'}>
              {copied ? <Check className="w-4 h-4 text-emerald-500" aria-hidden="true" /> : <Copy className="w-4 h-4" aria-hidden="true" />}
            </Button>
            {onDownload && (
              <Button size="sm" variant="ghost" onClick={onDownload} className="rounded-xl w-10 h-10 p-0" aria-label="Download result">
                <Download className="w-4 h-4" aria-hidden="true" />
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={handleShare} className="rounded-xl w-10 h-10 p-0" aria-label="Share result">
              <Share2 className="w-4 h-4" aria-hidden="true" />
            </Button>
          </div>
        )}
      </div>

      {/* Content */}
      <div className="flex-1 relative z-10">
        {empty ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-6">
            <div className="w-20 h-20 rounded-full bg-slate-100 dark:bg-white/5 flex items-center justify-center mb-6 border border-slate-200 dark:border-white/10">
              <Icon className="w-8 h-8 text-slate-300 dark:text-white/20" />
            </div>
            <p className="text-slate-400 dark:text-white/30 font-medium max-w-[200px] leading-relaxed">
              {emptyText}
            </p>
          </div>
        ) : (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className="prose prose-slate dark:prose-invert max-w-none h-full"
          >
            {typeof content === 'string' ? (
              <p className="text-slate-700 dark:text-white/80 whitespace-pre-wrap font-inter leading-relaxed text-sm lg:text-base">
                {content}
              </p>
            ) : (
              content
            )}
          </motion.div>
        )}
      </div>

      {/* Footer / Meta (Optional) */}
      {!empty && resolvedCopyText && (
        <div className="mt-8 pt-4 border-t border-slate-200/50 dark:border-white/5 flex items-center justify-between text-[10px] font-bold text-slate-400 dark:text-white/20 uppercase tracking-widest">
          <span>Processed by DocuShrink AI</span>
          <span>{resolvedCopyText.length} characters</span>
        </div>
      )}
    </div>
  );
}

// hardened incremental update v34 - docushrink architectural integrity
