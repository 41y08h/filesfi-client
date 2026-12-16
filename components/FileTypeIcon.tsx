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
  if (lowerMime.startsWith("image/") || /\.(png|jpe?g|gif|webp|svg|avif|bmp|ico)$/i.test(filename)) {
    Icon = ImageIcon;
  } else if (lowerMime.startsWith("video/") || /\.(mp4|mov|webm|mkv|avi|m4v)$/i.test(filename)) {
    Icon = Film;
  } else if (lowerMime.startsWith("audio/") || /\.(mp3|wav|flac|aac|ogg|m4a)$/i.test(filename)) {
    Icon = Music;
  } else if (ARCHIVE_EXT.test(filename) || lowerMime.includes("zip") || lowerMime.includes("compressed")) {
    Icon = FileArchive;
  } else if (SHEET_EXT.test(filename) || lowerMime.includes("spreadsheet") || lowerMime.includes("csv")) {
    Icon = FileSpreadsheet;
  } else if (CODE_EXT.test(filename) || lowerMime.includes("json") || lowerMime.includes("javascript")) {
    Icon = FileCode2;
  } else if (DOC_EXT.test(filename) || lowerMime.includes("pdf") || lowerMime.startsWith("text/")) {
    Icon = FileText;
  }

  return (
    <span
      className={`bg-black dark:bg-gray-950 text-white border border-transparent dark:border-gray-700 rounded-md p-2 flex-shrink-0 inline-flex items-center justify-center ${className}`}
    >
      <Icon className="w-4 h-4" />
    </span>
  );
};

export default FileTypeIcon;
