import React, { FC } from "react";
import {
  File,
  FileArchive,
  FileCode2,
  FileSpreadsheet,
  FileText,
  Film,
  Image as ImageIcon,
  Music,
} from "lucide-react";

interface Props {
  mimeType: string;
  filename: string;
  className?: string;
}

const CODE_EXT = /\.(ts|tsx|js|jsx|json|py|go|rs|java|c|cpp|h|css|scss|html|xml|yml|yaml|md|sh|sql)$/i;
const ARCHIVE_EXT = /\.(zip|tar|gz|tgz|rar|7z|bz2|xz)$/i;
const SHEET_EXT = /\.(csv|xlsx|xls|ods|tsv)$/i;
const DOC_EXT = /\.(pdf|doc|docx|txt|rtf|odt|ppt|pptx|key)$/i;

const FileTypeIcon: FC<Props> = ({ mimeType, filename, className = "" }) => {
  const lowerMime = (mimeType || "").toLowerCase();

  let Icon = File;
  let badge = "bg-[#E6E2D8] text-[#4C4943] dark:bg-[#2B2A26] dark:text-[#C5C0B6]";

  if (lowerMime.startsWith("image/") || /\.(png|jpe?g|gif|webp|svg|avif|bmp|ico)$/i.test(filename)) {
    Icon = ImageIcon;
    badge = "bg-[#DCEAE4] text-[#225440] dark:bg-[#1E352B] dark:text-emerald-300";
  } else if (lowerMime.startsWith("video/") || /\.(mp4|mov|webm|mkv|avi|m4v)$/i.test(filename)) {
    Icon = Film;
    badge = "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300";
  } else if (lowerMime.startsWith("audio/") || /\.(mp3|wav|flac|aac|ogg|m4a)$/i.test(filename)) {
    Icon = Music;
    badge = "bg-orange-100 text-orange-800 dark:bg-orange-500/15 dark:text-orange-300";
  } else if (ARCHIVE_EXT.test(filename) || lowerMime.includes("zip") || lowerMime.includes("compressed")) {
    Icon = FileArchive;
    badge = "bg-stone-200 text-stone-700 dark:bg-stone-700/40 dark:text-stone-300";
  } else if (SHEET_EXT.test(filename) || lowerMime.includes("spreadsheet") || lowerMime.includes("csv")) {
    Icon = FileSpreadsheet;
    badge = "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300";
  } else if (CODE_EXT.test(filename) || lowerMime.includes("json") || lowerMime.includes("javascript")) {
    Icon = FileCode2;
    badge = "bg-[#E2E4EA] text-[#2F3E5E] dark:bg-[#262B38] dark:text-sky-300";
  } else if (DOC_EXT.test(filename) || lowerMime.includes("pdf") || lowerMime.startsWith("text/")) {
    Icon = FileText;
    badge = "bg-rose-100 text-rose-800 dark:bg-rose-500/15 dark:text-rose-300";
  }

  return (
    <span
      className={`inline-flex h-10 w-10 items-center justify-center rounded-lg flex-shrink-0 ${badge} ${className}`}
    >
      <Icon className="h-4 w-4" />
    </span>
  );
};

export default FileTypeIcon;
