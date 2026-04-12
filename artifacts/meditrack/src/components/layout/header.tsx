import { Link } from "wouter";
import { Activity } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";

export function Header() {
  const { logout } = useAuth();

  return (
    <header className="sticky top-0 z-40 w-full bg-white/80 backdrop-blur-md border-b border-gray-100">
      <div className="container mx-auto px-4 h-16 flex items-center justify-between">
        <Link href="/dashboard" className="flex items-center gap-2 text-primary">
          <Activity className="h-6 w-6" />
          <span className="font-bold text-xl tracking-tight text-gray-900">MediTrack</span>
        </Link>
        
        <nav className="flex items-center gap-4">
          <button 
            onClick={logout}
            className="text-sm font-medium text-gray-500 hover:text-gray-900 transition-colors"
          >
            Sign out
          </button>
        </nav>
      </div>
    </header>
  );
}
