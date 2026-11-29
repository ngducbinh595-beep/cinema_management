import React from "react"
import { X, Play, Film } from "lucide-react"
import { getYouTubeEmbedUrl } from "@/lib/trailer"

interface TrailerModalProps {
  isOpen: boolean
  onClose: () => void
  movieTitle?: string
  trailerUrl?: string | null
}

export const TrailerModal: React.FC<TrailerModalProps> = ({
  isOpen,
  onClose,
  movieTitle = "Tín hiệu từ ngày mai",
  trailerUrl,
}) => {
  if (!isOpen) return null

  const embedUrl = getYouTubeEmbedUrl(trailerUrl, true)
  const rawUrl = trailerUrl?.trim() || ""

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-md animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-4xl overflow-hidden rounded-2xl border border-[#243041] bg-[#0f1722] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#1f2c3d] px-6 py-4">
          <div className="flex items-center gap-2">
            <Play className="size-4 text-[#caef6b] fill-current" />
            <h3 className="font-bold text-white">Trailer: {movieTitle}</h3>
          </div>
          <button
            onClick={onClose}
            aria-label="Đóng trailer"
            className="rounded-lg p-1.5 text-[#9ba9ba] hover:bg-[#192331] hover:text-white transition-colors cursor-pointer"
          >
            <X className="size-5" />
          </button>
        </div>

        {/* Video Player */}
        <div className="relative aspect-video w-full bg-black flex flex-col items-center justify-center">
          {embedUrl ? (
            <iframe
              src={embedUrl}
              title={`Trailer ${movieTitle}`}
              className="h-full w-full border-0"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
            />
          ) : rawUrl ? (
            <video
              src={rawUrl}
              controls
              autoPlay
              className="h-full w-full object-contain"
            />
          ) : (
            <div className="flex flex-col items-center justify-center p-8 text-center">
              <div className="size-16 rounded-full border border-[#243041] bg-[#121923] flex items-center justify-center text-[#9ba9ba]">
                <Film className="size-7" />
              </div>
              <p className="mt-4 text-base font-bold text-white">
                {movieTitle}
              </p>
              <p className="mt-1 text-xs text-[#9ba9ba] max-w-md">
                Phim này chưa được gắn link trailer chính thức. Quản trị viên có thể bổ sung link YouTube trong trang Quản lý phim.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
